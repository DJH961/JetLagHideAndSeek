/** Areas out of a grid of heights. Pure, so that a worker can run it. */
import * as turf from "@turf/turf";
import type { Feature, MultiPolygon } from "geojson";

import { type Grid, gridPoints } from "@/maps/grid";

/** Heights in metres. */
export type Heights = Grid;

/** Where the height is from `low` to `high`. */
export const landBetween = (heights: Heights, low: number, high: number) => {
    const points = gridPoints(heights).map(({ lng, lat }, n) =>
        turf.point([lng, lat], { v: heights.values[n] }),
    );
    const bands = turf.isobands(turf.featureCollection(points), [low, high], {
        zProperty: "v",
    });
    return (bands.features.find((f) => f.geometry.coordinates.length) ??
        null) as Feature<MultiPolygon> | null;
};

/** Where it is at most `reach` metres above or below the sea. */
export const lowLand = (heights: Heights, reach: number) =>
    landBetween(heights, -reach, reach);
