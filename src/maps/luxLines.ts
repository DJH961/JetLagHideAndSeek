/*
 * All train, tram and bus lines of Luxembourg with their stops and their way
 * along rails and streets, as `scripts/build-lux-lines.py` sums them up. So
 * lines need no map server there. © OpenStreetMap contributors (ODbL); a few
 * lines from the timetable of the Administration des transports publics, CC BY.
 */
import * as turf from "@turf/turf";
import _ from "lodash";

import { cacheFetch, CacheType, type StationPlace } from "@/maps/api";
import { inLuxembourg, metresToBorder } from "@/maps/luxembourg";

/** Change it with the file, so that phones do not keep the old one. */
const VERSION = "2026-12-28";

export interface LuxLines {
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

let loading: Promise<LuxLines | null> | null = null;

/** Null when it cannot be had now; the next call tries again. */
export const loadLuxLines = () => {
    loading ??= (async () => {
        try {
            const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
            const response = await cacheFetch(
                `${base}lux-lines.json?v=${VERSION}`,
                undefined,
                CacheType.PERMANENT_CACHE,
            );
            const data = response.ok ? await response.json() : null;
            if (data?.nodes && data.relations && data.shapes) return data;
        } catch {
            // The map servers have them too
        }
        loading = null;
        return null;
    })();
    return loading;
};

/** Its border is only known to about 100 m, and so are stations at it. */
const BORDER_METRES = 500;

/** Whether all these stops are in Luxembourg, whose lines are known. */
export const allInLuxembourg = (stops: StationPlace[]) =>
    stops.length > 0 &&
    stops.every((stop) => {
        const [lng, lat] = turf.getCoord(stop);
        return (
            inLuxembourg(lat, lng) || metresToBorder(lat, lng) < BORDER_METRES
        );
    });

/** As the map server would answer: every direction, then its stops. */
export const luxElements = _.memoize((data: LuxLines) =>
    data.relations.flatMap(([id, route, ref, colour, stops]) => [
        { type: "relation", id, tags: { route, ref, colour } },
        ..._.uniq(stops).map((index) => {
            const [node, lat, lon] = data.nodes[index];
            return { type: "node", id: node, lat, lon };
        }),
    ]),
);
luxElements.cache = new WeakMap();

const relationsOf = _.memoize(
    (data: LuxLines) => new Map(data.relations.map((x) => [x[0], x])),
);
relationsOf.cache = new WeakMap();

/** The stops of one direction in order, like a relation of the map server. */
export const luxRelation = (data: LuxLines | null, id: number) => {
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

export const luxWay = (data: LuxLines | null, line: string): LineWay | null => {
    const shape = data?.shapes[line];
    if (!shape) return null;
    const [main, ...ways] = shape;
    const paths = ways.map(decodeWay);
    return { main: paths.slice(0, main), branches: paths.slice(main) };
};
