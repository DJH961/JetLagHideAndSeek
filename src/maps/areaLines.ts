/**
 * The lines of an area pack with their stops and their way along rails and
 * streets, as `scripts/areas/build_lines.py` sums them up in the pack's
 * `lines.json`. So lines need no map server there.
 */
import * as turf from "@turf/turf";
import _ from "lodash";

import {
    AREA_PACKS,
    type AreaPack,
    nearPack,
    publicAreaFile,
} from "@/lib/areas";
import { cacheFetch, CacheType, type StationPlace } from "@/maps/api";

export interface AreaLines {
    nodes: [id: number, lat: number, lng: number][];
    /** Directions of the lines, each with its stops in order. */
    relations: [
        id: number,
        route: string,
        ref: string,
        colour: string,
        stops: number[],
    ][];
    /** By line id: how many of the ways are the main one, then all ways. */
    shapes: Record<string, [main: number, ...ways: string[]]>;
}

type Point = [lat: number, lng: number];

/** How a line runs; pieces which are not joined have a gap between them. */
export interface LineWay {
    main: Point[][];
    /** Where other directions and trips go another way. */
    branches: Point[][];
}

const loading = new Map<string, Promise<AreaLines | null>>();

/** Null when it cannot be had now; the next call tries again. */
export const loadAreaLines = (pack: AreaPack) => {
    let found = loading.get(pack.id);
    if (!found) {
        found = (async () => {
            try {
                const response = await cacheFetch(
                    `${publicAreaFile(pack, "lines.json")}?v=${pack.lineData!.version}`,
                    undefined,
                    CacheType.PERMANENT_CACHE,
                );
                const data = response.ok ? await response.json() : null;
                if (data?.nodes && data.relations && data.shapes) return data;
            } catch {
                // The map servers have them too
            }
            loading.delete(pack.id);
            return null;
        })();
        loading.set(pack.id, found);
    }
    return found;
};

const coords = (stop: StationPlace) => {
    const [lng, lat] = turf.getCoord(stop);
    return [lat, lng] as const;
};

const withLines = () => AREA_PACKS.filter((x) => x.lineData);

/** The pack in which all these stops are, whose lines are known. */
export const linesPackFor = (stops: StationPlace[]) =>
    stops.length > 0
        ? withLines().find((pack) =>
              stops.every((stop) => nearPack(pack, ...coords(stop))),
          )
        : undefined;

/** Packs which the game reaches into, such as one across a border. */
let reached: AreaPack[] = [];

export const noteStops = (stops: StationPlace[]) => {
    reached = withLines().filter((pack) =>
        stops.some((stop) => nearPack(pack, ...coords(stop))),
    );
};

const relationsOf = _.memoize(
    (data: AreaLines) => new Map(data.relations.map((x) => [x[0], x])),
);
relationsOf.cache = new WeakMap();

/** The shipped lines which hold this direction, if any. */
export const linesWith = async (relation: number) => {
    for (const pack of reached) {
        const data = await loadAreaLines(pack);
        if (data && relationsOf(data).has(relation)) return data;
    }
    return null;
};

const shorter = new WeakMap<AreaLines, Map<string, AreaLines>>();

/** Without the lines of these names; the same object when there are none. */
export const withoutLines = (data: AreaLines, refs: string[]): AreaLines => {
    if (refs.length === 0) return data;
    const known = shorter.get(data) ?? new Map<string, AreaLines>();
    shorter.set(data, known);
    const key = [...refs].sort().join("\n");
    const out = new Set(refs);
    const found = known.get(key) ?? {
        ...data,
        relations: data.relations.filter((x) => !out.has(x[2])),
        shapes: _.omitBy(data.shapes, (_way, id) =>
            out.has(id.slice(id.indexOf(" ") + 1)),
        ),
    };
    known.set(key, found);
    return found;
};

/** As the map server would answer: every direction, then its stops. */
export const areaElements = _.memoize((data: AreaLines) =>
    data.relations.flatMap(([id, route, ref, colour, stops]) => [
        { type: "relation", id, tags: { route, ref, colour } },
        ..._.uniq(stops).map((index) => {
            const [node, lat, lon] = data.nodes[index];
            return { type: "node", id: node, lat, lon };
        }),
    ]),
);
areaElements.cache = new WeakMap();

/** The stops of one direction in order, like a relation of the map server. */
export const areaRelation = (data: AreaLines | null, id: number) => {
    const found = data && relationsOf(data).get(id);
    return found
        ? {
              members: found[4].map((index) => ({
                  type: "node",
                  ref: data.nodes[index][0],
              })),
          }
        : null;
};

/** Google's polyline format with five digits. */
export const decodeWay = (text: string): Point[] => {
    const out: Point[] = [];
    const at = [0, 0];
    let i = 0;
    while (i < text.length) {
        for (const axis of [0, 1]) {
            let value = 0;
            let shift = 0;
            let byte: number;
            do {
                byte = text.charCodeAt(i++) - 63;
                value |= (byte & 31) << shift;
                shift += 5;
            } while (byte >= 32);
            at[axis] += value & 1 ? ~(value >> 1) : value >> 1;
        }
        out.push([at[0] / 1e5, at[1] / 1e5]);
    }
    return out;
};

export const areaWay = (
    data: AreaLines | null,
    line: string,
): LineWay | null => {
    const shape = data?.shapes[line];
    if (!shape) return null;
    const [main, ...ways] = shape;
    const paths = ways.map(decodeWay);
    return { main: paths.slice(0, main), branches: paths.slice(main) };
};
