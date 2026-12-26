/** Which bus, tram and train lines stop at which station. */
import * as turf from "@turf/turf";
import _ from "lodash";

import { getOverpassData, type StationPlace } from "@/maps/api";
import { allStops } from "@/maps/geo-utils";

export type LineMode = "train" | "tram" | "bus";

export interface Line {
    id: string;
    ref: string;
    mode: LineMode;
    /** The operator's own colour, as #rrggbb. */
    color?: string;
    /** Ids of the stop locations it serves. */
    stops: Set<string>;
    /** The direction with the most stops, which gives their order. */
    route: { id: number; stops: Map<number, string> };
}

/** Trains stop at a point on the track, some way from the station's own. */
const STATION_REACH_METRES = 400;
const MODES: LineMode[] = ["train", "tram", "bus"];

const modeOf = (route: string): LineMode =>
    route === "bus" ? "bus" : route === "tram" ? "tram" : "train";

const refOf = (tags: Record<string, string>) =>
    tags.ref?.trim() || tags.name?.split(":")[0].trim() || "";

const linesQuery = (stops: StationPlace[]) => {
    // Rounded outwards, so that the answer in the cache fits next time as well
    const [w, s, e, n] = turf
        .bbox(turf.featureCollection(stops))
        .map((x, i) =>
            ((i < 2 ? Math.floor(x * 100) : Math.ceil(x * 100)) / 100).toFixed(
                2,
            ),
        );
    const box = `(${s},${w},${n},${e})`;
    return `
[out:json][timeout:25];
(node[highway=bus_stop]${box};node[railway~"^(tram_stop|station|halt|stop)$"]${box};)->.s;
rel(bn.s)[route~"^(bus|tram|train|light_rail|subway)$"]->.r;
foreach.r->.x(.x out tags;node.s(r.x);out skel;);
`;
};

/** All lines at these stations: trains, then trams, then buses by number. */
export const loadLines = async (
    places: StationPlace[],
    signal?: AbortSignal,
): Promise<Line[]> => {
    const stops = allStops(places);
    if (stops.length === 0) return [];
    const { elements } = await getOverpassData(
        linesQuery(stops),
        undefined,
        undefined,
        { signal },
    );

    const known = new Set(stops.map((x) => x.properties.id));
    const stations = stops.filter((x) =>
        ["station", "halt"].includes(x.properties.railway ?? ""),
    );
    const stationAt = _.memoize(
        (node: { id: number; lat: number; lon: number }) => {
            const at = [node.lon, node.lat];
            const away = (x: StationPlace) =>
                turf.distance(at, x, { units: "meters" });
            const nearest = _.minBy(stations, away);
            return nearest && away(nearest) <= STATION_REACH_METRES
                ? nearest.properties.id
                : undefined;
        },
        (node) => node.id,
    );

    const lines = new Map<string, Line>();
    let line: Line | undefined;
    let route: Line["route"] | undefined;
    // Every line is followed by its stops
    for (const element of elements as any[]) {
        if (element.type === "relation") {
            const mode = modeOf(element.tags.route);
            const ref = refOf(element.tags);
            const id = `${mode} ${ref}`;
            line = ref
                ? (lines.get(id) ?? {
                      id,
                      ref,
                      mode,
                      stops: new Set(),
                      route: { id: element.id, stops: new Map() },
                  })
                : undefined;
            if (!line) continue;
            route = { id: element.id, stops: new Map() };
            lines.set(id, line);
            if (/^#[\da-f]{6}$/i.test(element.tags.colour ?? "")) {
                line.color ??= element.tags.colour;
            }
        } else if (line && route) {
            const own = `node/${element.id}`;
            const id = known.has(own)
                ? own
                : line.mode === "train"
                  ? stationAt(element)
                  : undefined;
            if (!id) continue;
            line.stops.add(id);
            route.stops.set(element.id, id);
            if (route.stops.size > line.route.stops.size) line.route = route;
        }
    }

    return [...lines.values()]
        .filter((x) => x.stops.size > 0)
        .sort(
            (a, b) =>
                MODES.indexOf(a.mode) - MODES.indexOf(b.mode) ||
                a.ref.localeCompare(b.ref, undefined, { numeric: true }),
        );
};

/** The lines at a station, at any of its locations still possible. */
export const linesAt = (lines: Line[], place: StationPlace) => {
    const ids = allStops([place]).map((x) => x.properties.id);
    return lines.filter((line) => ids.some((id) => line.stops.has(id)));
};

/** Ids of the stop locations of a line, in the order it serves them. */
export const loadStopOrder = async (
    { route }: Line,
    signal?: AbortSignal,
): Promise<string[]> => {
    const { elements } = await getOverpassData(
        `[out:json][timeout:25];relation(${route.id});out body;`,
        undefined,
        undefined,
        { signal },
    );
    const members: any[] = (elements as any[])[0]?.members ?? [];
    return _.uniq(
        members.flatMap((x) =>
            x.type === "node" ? (route.stops.get(x.ref) ?? []) : [],
        ),
    );
};
