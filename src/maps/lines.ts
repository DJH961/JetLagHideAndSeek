/** Which bus, tram and train lines stop at which station. */
import * as turf from "@turf/turf";
import _ from "lodash";

import { type AreaPack, readyTypes } from "@/lib/areas";
import { shipLinesOff } from "@/lib/ships";
import {
    CacheType,
    getOverpassData,
    type RequestOptions,
    type StationPlace,
    storeOverpass,
} from "@/maps/api";
import {
    areaElements,
    areaRelation,
    linesPackFor,
    linesWith,
    loadAreaLines,
    noteStops,
    withoutLines,
} from "@/maps/areaLines";
import { allStops } from "@/maps/geo-utils";
import { supersetBox } from "@/maps/stations";

/** Ferries and funiculars only come from the lines of an area pack. */
export type LineMode = "train" | "tram" | "bus" | "ferry" | "funicular";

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
/** Trains last: within one city they stop at few stations. */
const MODES: LineMode[] = ["tram", "bus", "train", "funicular", "ferry"];

const modeOf = (route: string): LineMode =>
    MODES.find((mode) => mode === route) ?? "train";

export const refOf = (tags: Record<string, string>) =>
    tags.ref?.trim() || tags.name?.split(":")[0].trim() || "";

const linesQuery = async (stops: StationPlace[], signal?: AbortSignal) => {
    const own = turf.bbox(turf.featureCollection(stops));
    // The box of all station types, so that changing them keeps the query
    const all = await supersetBox(signal);
    const fits =
        all &&
        all[0] <= own[0] &&
        all[1] <= own[1] &&
        all[2] >= own[2] &&
        all[3] >= own[3];
    // Rounded outwards, so that the answer in the cache fits next time as well
    const [w, s, e, n] = (fits ? all : own).map((x, i) =>
        ((i < 2 ? Math.floor(x * 100) : Math.ceil(x * 100)) / 100).toFixed(2),
    );
    const box = `(${s},${w},${n},${e})`;
    return `
[out:json][timeout:25];
(node[highway=bus_stop]${box};node[railway~"^(tram_stop|station|halt|stop)$"]${box};)->.s;
rel(bn.s)[route~"^(bus|tram|train|light_rail|subway)$"]->.r;
foreach.r->.x(.x out tags;node.s(r.x);out skel;);
`;
};

/** The lines of an area pack come with the app; null for stops elsewhere. */
export const ownLines = async (stops: StationPlace[]) => {
    const pack = linesPackFor(stops);
    const modes = pack?.lineData?.modes;
    // A file with trains only is no answer for bus stops
    const missing = ({ properties: p }: StationPlace) =>
        (p.highway === "bus_stop" && !modes!.includes("bus")) ||
        ((p.railway === "tram_stop" || p.tram === "yes") &&
            !modes!.includes("tram"));
    if (modes && stops.some(missing)) return null;
    const data = pack && (await loadAreaLines(pack));
    return data ? withoutLines(data, shipLinesOff(pack)) : null;
};

/** Further apart than this, in degrees, two routes never meet. */
const APART = 0.005;

/**
 * Towns number their own lines: where routes of one number never come near each
 * other, each group gets a name, such as "1 (Konstanz)". The same on every
 * phone, as it only depends on the answer of the map server.
 */
export const tellApart = (elements: any[]): any[] => {
    interface Route {
        id: number;
        tags: Record<string, string>;
        cells: Set<string>;
    }
    const byLine = new Map<string, Route[]>();
    let route: Route | undefined;
    for (const x of elements) {
        if (x.type === "relation") {
            route = { id: x.id, tags: x.tags, cells: new Set() };
            const ref = refOf(x.tags);
            if (!ref) continue;
            const line = `${modeOf(x.tags.route)} ${ref}`;
            byLine.set(line, [...(byLine.get(line) ?? []), route]);
        } else if (route) {
            const [i, j] = [x.lat, x.lon].map((v) => Math.floor(v / APART));
            route.cells.add(`${i} ${j}`);
        }
    }
    const names = new Map<number, string>();
    for (const routes of byLine.values()) {
        let groups: Route[][] = [];
        for (const one of _.sortBy(routes, "id")) {
            const around = new Set(
                [...one.cells].flatMap((cell) => {
                    const [i, j] = cell.split(" ").map(Number);
                    return [-1, 0, 1].flatMap((a) =>
                        [-1, 0, 1].map((b) => `${i + a} ${j + b}`),
                    );
                }),
            );
            const [near, far] = _.partition(
                groups,
                (group) =>
                    !one.cells.size ||
                    group.some(
                        (x) =>
                            !x.cells.size ||
                            [...x.cells].some((cell) => around.has(cell)),
                    ),
            );
            groups = [...far, [...near.flat(), one]];
        }
        if (groups.length < 2) continue;
        groups = _.sortBy(groups, (group) => _.minBy(group, "id")!.id);
        const said = (key: string) =>
            groups.map((group) =>
                _.minBy(group, "id")!.tags[key]?.split(";")[0].trim(),
            );
        const labels =
            ["network", "operator", "from", "to"]
                .map(said)
                .find(
                    (x) => x.every(Boolean) && _.uniq(x).length === x.length,
                ) ?? groups.map((_group, i) => `${i + 1}`);
        groups.forEach((group, i) =>
            group.forEach((x) =>
                names.set(x.id, `${refOf(x.tags)} (${labels[i]})`),
            ),
        );
    }
    return elements.map((x) =>
        x.type === "relation" && names.has(x.id)
            ? { ...x, tags: { ...x.tags, ref: names.get(x.id) } }
            : x,
    );
};

/** All lines at these stations: trams, buses, then trains, by number. */
export const loadLines = async (
    places: StationPlace[],
    signal?: AbortSignal,
): Promise<Line[]> => {
    const stops = allStops(places);
    if (stops.length === 0) return [];
    noteStops(stops);
    const own = await ownLines(stops);
    signal?.throwIfAborted();
    const { elements } = own
        ? { elements: areaElements(own) }
        : {
              elements: tellApart(
                  (
                      await getOverpassData(
                          await linesQuery(stops, signal),
                          undefined,
                          undefined,
                          { signal, priority: "low" },
                      )
                  ).elements as any[],
              ),
          };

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

const stopOrderQuery = (relation: number | string) =>
    `[out:json][timeout:25];relation(${relation});out body;`;

const COMBINED_ORDERS =
    /^\[out:json\]\[timeout:25\];relation\(id:[\d,]+\);out body;$/;
/** Keeps the URL of the combined query short enough. */
const RELATIONS_PER_QUERY = 500;

/** Only what `loadStopOrder` reads, to keep the cache small. */
const slimRelations = (elements: any[]) =>
    elements
        .filter((x) => x?.type === "relation" && Number.isInteger(x.id))
        .map((x) => ({
            type: "relation",
            id: x.id as number,
            members: (Array.isArray(x.members) ? x.members : [])
                .filter((m: any) => m?.type === "node")
                .map((m: any) => ({ type: "node", ref: m.ref })),
        }));

/**
 * Stores each line's part of a combined stop order response, where
 * `loadStopOrder` looks for it. Other responses are ignored.
 */
export const storeStopOrders = async (query: string, elements: any[]) => {
    if (!COMBINED_ORDERS.test(query)) return;
    await Promise.all(
        slimRelations(elements).map((relation) =>
            storeOverpass(
                stopOrderQuery(relation.id),
                CacheType.CACHE,
                JSON.stringify({ elements: [relation] }),
            ),
        ),
    );
};

/**
 * Downloads the lines at these stations and the stop order of every direction,
 * whichever station types are chosen later.
 */
export const prepareLines = async (
    places: StationPlace[],
    signal?: AbortSignal,
    onData?: RequestOptions["onData"],
) => {
    const stops = allStops(places);
    if (stops.length === 0) return;
    if (await ownLines(stops)) return;
    const { elements } = await getOverpassData(
        await linesQuery(stops, signal),
        undefined,
        undefined,
        { signal, onData },
    );
    const ids = _.sortBy(
        _.uniq(
            (elements as any[])
                .filter((x) => x.type === "relation" && refOf(x.tags))
                .map((x) => x.id as number),
        ),
    );
    for (const chunk of _.chunk(ids, RELATIONS_PER_QUERY)) {
        const query = stopOrderQuery(`id:${chunk.join(",")}`);
        const data = await getOverpassData(query, undefined, undefined, {
            signal,
        });
        const slim = slimRelations(data.elements);
        const text = JSON.stringify({ elements: slim });
        await storeOverpass(query, CacheType.CACHE, text);
        await storeStopOrders(query, slim);
        onData?.({
            query,
            cacheType: CacheType.CACHE,
            fixedHost: false,
            text,
        });
    }
};

const orderOf = ({ route }: Line, relation: any): string[] =>
    _.uniq(
        ((relation?.members ?? []) as any[]).flatMap((x) =>
            x.type === "node" ? (route.stops.get(x.ref) ?? []) : [],
        ),
    );

/**
 * As `loadStopOrder`, for many lines with a single download for those not yet
 * on this phone. By line id.
 */
export const loadStopOrders = async (
    lines: Line[],
    signal?: AbortSignal,
): Promise<Map<string, string[]>> => {
    const orders = new Map<string, string[]>();
    const missing: Line[] = [];
    for (const line of lines) {
        const own = areaRelation(await linesWith(line.route.id), line.route.id);
        if (own) {
            orders.set(line.id, orderOf(line, own));
            continue;
        }
        const kept = await getOverpassData(
            stopOrderQuery(line.route.id),
            undefined,
            undefined,
            { signal, cachedOnly: true },
        );
        if (kept) orders.set(line.id, orderOf(line, kept.elements[0]));
        else missing.push(line);
    }
    for (const some of _.chunk(missing, RELATIONS_PER_QUERY)) {
        const ids = _.sortBy(_.uniq(some.map((x) => x.route.id)));
        const query = stopOrderQuery(`id:${ids.join(",")}`);
        const { elements } = await getOverpassData(
            query,
            undefined,
            undefined,
            { signal, priority: "low" },
        );
        await storeStopOrders(query, elements);
        for (const line of some) {
            const relation = (elements as any[]).find(
                (x) => x.id === line.route.id,
            );
            orders.set(line.id, orderOf(line, relation));
        }
    }
    return orders;
};

/** Ids of the stop locations of a line, in the order it serves them. */
export const loadStopOrder = async (
    line: Line,
    signal?: AbortSignal,
): Promise<string[]> => {
    const { route } = line;
    const own = areaRelation(await linesWith(route.id), route.id);
    if (own) return orderOf(line, own);
    const { elements } = await getOverpassData(
        stopOrderQuery(route.id),
        undefined,
        undefined,
        { signal, priority: "low" },
    );
    return orderOf(line, (elements as any[])[0]);
};

const parts = (id: string) => {
    const [mode, ...ref] = id.split(" ");
    return { mode, ref: ref.join(" ") };
};

/** Ferries and funiculars, where the pack of the area knows of them. */
const rareModes = (pack?: AreaPack): LineMode[] => {
    if (!pack) return [];
    const types = readyTypes(pack);
    return [
        ...(types.includes("Ferry") || pack.ships?.length
            ? (["ferry"] as const)
            : []),
        ...(types.includes("Funicular") ? (["funicular"] as const) : []),
    ];
};

/** What one can ask for as a transport with these stations. */
export const transportsAt = (places: StationPlace[]): LineMode[] => [
    "train",
    "tram",
    "bus",
    ...rareModes(linesPackFor(allStops(places))),
];

/** Which transport stops here, by the stop's own kind: trains and a ferry. */
const modeAt = (
    { properties: p }: StationPlace,
    rare: LineMode[],
): LineMode[] => {
    const ferry = rare.includes("ferry") && p.amenity === "ferry_terminal";
    const main =
        p.railway === "tram_stop" || p.tram === "yes"
            ? "tram"
            : p.railway === "funicular" && rare.includes("funicular")
              ? "funicular"
              : p.railway
                ? "train"
                : "bus";
    if (!ferry) return [main];
    return main === "bus" ? ["ferry"] : [main, "ferry"];
};

/** Questions about the seekers' line or their transport. */
const LINE_TYPES = ["same-line", "same-mode"];

export const isLineQuestion = (question: { id: string; data: any }) =>
    question.id === "matching" && LINE_TYPES.includes(question.data.type);

/**
 * What such a question names: `line` is an id such as "bus 14", or only
 * "bus" when asking about the transport.
 */
export interface LineData {
    type: string;
    line?: string;
}

/** "Bus 14" or "Bus"; ferries and funiculars have names, not numbers. */
export const lineText = ({ type, line = "" }: LineData) => {
    const { mode, ref } = parts(line);
    const name = mode[0]?.toUpperCase() + mode.slice(1);
    if (type === "same-mode") return name;
    return ref && (mode === "ferry" || mode === "funicular")
        ? ref
        : `${name} ${ref}`;
};

/** `line` as far as it still fits after changing the type of question. */
export const lineFor = (type: string, line?: string) => {
    if (!line) return undefined;
    const { mode, ref } = parts(line);
    if (type === "same-mode") return mode;
    return ref ? line : undefined;
};

const linesAsked = (lines: Line[], { type, line }: Required<LineData>) =>
    lines.filter((x) =>
        type === "same-mode" ? x.mode === parts(line).mode : x.id === line,
    );

/**
 * The lines a question is about, and the stop locations of every station they
 * reach. One location counts for its whole station, whichever one the hiders
 * used. Null when no line is chosen or it isn't known here.
 */
export const askedAbout = async (
    places: StationPlace[],
    { type, line }: LineData,
    signal?: AbortSignal,
): Promise<{ lines: Line[]; stops: Set<string> } | null> => {
    if (!line) return null;
    const isMode = type === "same-mode";
    const all = loadLines(places, signal);
    // The stops themselves tell their transport, so this works without lines
    const lines = linesAsked(isMode ? await all.catch(() => []) : await all, {
        type,
        line,
    });
    signal?.throwIfAborted();
    if (!isMode && lines.length === 0) return null;
    const rare = isMode ? rareModes(linesPackFor(allStops(places))) : [];
    const reaches = (place: StationPlace) =>
        isMode
            ? allStops([place]).some((stop) =>
                  modeAt(stop, rare).some((mode) => mode === line),
              )
            : linesAt(lines, place).length > 0;
    return {
        lines,
        stops: new Set(
            allStops(places.filter(reaches)).map((x) => x.properties.id),
        ),
    };
};
