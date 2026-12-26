import * as turf from "@turf/turf";
import type { Point } from "geojson";
import { describe, expect, it } from "vitest";

import { geoSpatialVoronoi } from "@/maps/geo-utils/voronoi";

// Small seeded generator so that failures can be repeated
const generator = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
};

/** Share of random spots whose cell isn't the one of their closest point. */
const wrongShare = (
    points: [number, number][],
    spread: number,
    random: () => number,
    tests = 40,
) => {
    const collection = turf.featureCollection(
        points.map((x, i) => turf.point(x, { i })),
    );
    const cells = geoSpatialVoronoi(collection);
    const [lng, lat] = turf.center(collection).geometry.coordinates;
    let wrong = 0;
    for (let n = 0; n < tests; n++) {
        const spot = turf.point([
            lng + (random() - 0.5) * spread,
            lat + (random() - 0.5) * spread,
        ]);
        const ordered = points
            .map((x, i) => ({ i, distance: turf.distance(x, spot) }))
            .sort((a, b) => a.distance - b.distance);
        // Skip spots practically on a border
        if (
            ordered.length > 1 &&
            ordered[1].distance - ordered[0].distance <
                ordered[0].distance * 0.002 + 0.001
        )
            continue;
        const containing = cells.features.filter((x) =>
            turf.booleanPointInPolygon(spot, x),
        );
        if (
            containing.length !== 1 ||
            (containing[0].properties!.site as any).properties.i !==
                ordered[0].i
        )
            wrong++;
    }
    return wrong / tests;
};

describe("geoSpatialVoronoi", () => {
    it.each([1, 2, 3, 4, 8, 40])(
        "is exact for %i places in a city",
        (count) => {
            const random = generator(count);
            for (let round = 0; round < 40; round++) {
                const lat = random() * 120 - 60;
                const lng = random() * 340 - 170;
                const points = Array.from(
                    { length: count },
                    () =>
                        [lng + random() * 0.3, lat + random() * 0.3] as [
                            number,
                            number,
                        ],
                );
                expect(wrongShare(points, 0.8, random)).toBe(0);
            }
        },
    );

    it("is exact across a country", () => {
        const random = generator(7);
        for (let round = 0; round < 20; round++) {
            const points = Array.from(
                { length: 12 },
                () =>
                    [-120 + random() * 50, 27 + random() * 20] as [
                        number,
                        number,
                    ],
            );
            expect(wrongShare(points, 30, random)).toBe(0);
        }
    });

    it("handles two places at the same spot", () => {
        const cells = geoSpatialVoronoi(
            turf.points([
                [6.13, 49.61],
                [6.13, 49.61],
                [6.2, 49.6],
            ]),
        );
        expect(cells.features).toHaveLength(3);
        expect(
            turf.booleanPointInPolygon(
                turf.point([6.1, 49.61]) as GeoJSON.Feature<Point>,
                cells.features[1],
            ),
        ).toBe(true);
    });
});
