/** Areas out of a grid of heights. Pure, so that a worker can run it. */
import * as turf from "@turf/turf";
import type { Feature, MultiPolygon } from "geojson";

import type { Box } from "@/maps/nearestShape";

/** Heights in metres, row by row from the south west. */
export interface Heights {
    box: Box;
    columns: number;
    rows: number;
    values: number[];
}

export const gridPoints = ({
    box: [west, south, east, north],
    columns,
    rows,
}: Pick<Heights, "box" | "columns" | "rows">) =>
    Array.from({ length: columns * rows }, (_, n) => ({
        lng: west + ((east - west) * (n % columns)) / (columns - 1),
        lat: south + ((north - south) * Math.floor(n / columns)) / (rows - 1),
    }));

/** Where it is at most `reach` metres above or below the sea. */
export const lowLand = (heights: Heights, reach: number) => {
    const points = gridPoints(heights).map(({ lng, lat }, n) =>
        turf.point([lng, lat], { v: heights.values[n] }),
    );
    const bands = turf.isobands(
        turf.featureCollection(points),
        [-reach, reach],
        { zProperty: "v" },
    );
    return (bands.features.find((f) => f.geometry.coordinates.length) ??
        null) as Feature<MultiPolygon> | null;
};
