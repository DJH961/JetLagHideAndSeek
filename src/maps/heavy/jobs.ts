/**
 * The work which takes too long for the page. Nothing here may use the page's
 * stores, as it runs in a worker.
 */
import type { Feature } from "geojson";
import osmtogeojson from "osmtogeojson";

import {
    metresToForeign,
    metresToNearest,
    splitByDistance,
    splitByForeign,
} from "@/maps/geo-utils/many";
import type { Shape } from "@/maps/geo-utils/rings";

import { landAt, nearestAt } from "./land";
import { landBetween, lowLand } from "./lowLand";

type Spot = { lat: number; lng: number };
/** Long lists stay in the worker; `features` only comes the first time. */
export interface Kept {
    id: number;
    features?: Feature<any>[];
}

const kept = new Map<number, Feature<any>[]>();
const KEPT = 4;
const listOf = ({ id, features }: Kept) => {
    if (features) {
        kept.set(id, features);
        if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
    }
    return kept.get(id)!;
};

export const jobs = {
    landAt,
    landBetween,
    lowLand,
    nearestAt,
    toFeatures: (elements: unknown[]): Feature<any>[] =>
        osmtogeojson({ elements }).features.map(({ geometry }) => ({
            type: "Feature",
            geometry,
            properties: {},
        })),
    splitByDistance: (list: Kept, at: Spot, area: Shape) =>
        splitByDistance(listOf(list), at, area),
    splitByForeign: (list: Kept, at: Spot, area: Shape) =>
        splitByForeign(listOf(list), at, area),
    metresToForeign: (list: Kept, spots: Spot[]) => {
        const lands = listOf(list);
        return spots.map((x) => metresToForeign(lands, x));
    },
    metresToNearest: (list: Kept, spots: Spot[]) => {
        const features = listOf(list);
        return spots.map((x) => metresToNearest(features, x));
    },
};

export type Jobs = typeof jobs;
