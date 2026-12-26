import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";

import type { Question } from "@/maps/schema";

export type Area = Feature<Polygon | MultiPolygon>;
export type MapArea = FeatureCollection<Polygon | MultiPolygon>;

/**
 * The part of `mapData` that is still possible given this one question, or
 * null when nothing is left. Independent of all other questions, and cached
 * per `mapData` object and relevant question content (not colour, collapsed
 * state or lock), so unchanged questions are free. Rejects with an AbortError
 * when `signal` aborts and with OverpassError when data can't be loaded.
 */
export const computeQuestionArea = async (
    _question: Question,
    _mapData: MapArea,
    _signal?: AbortSignal,
): Promise<Area | null> => {
    throw new Error("Not implemented");
};

/** Intersection of all areas with `mapData`, or null when nothing is left. */
export const combineAreas = (
    _mapData: MapArea,
    _areas: (Area | null)[],
): Area | null => {
    throw new Error("Not implemented");
};
