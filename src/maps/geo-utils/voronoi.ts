import * as turf from "@turf/turf";
import type {
    Feature,
    FeatureCollection,
    MultiPolygon,
    Point,
    Polygon,
    Position,
} from "geojson";

type Vector = [number, number, number];

const RADIANS = Math.PI / 180;
/** Cells reach at most this far from their point, which covers any game. */
const MAX_REACH_DEGREES = 45;
const START_CORNERS = 72;
/**
 * Borders are great circles, so they need points in between on a flat map:
 * dense around the point itself (borders stay within about a metre), and
 * wider apart the further away they are.
 */
const EDGE_STEP = 0.05 * RADIANS;
const EDGE_STEP_PER_DISTANCE = 0.02;

const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const toVector = ([lng, lat]: Position): Vector => [
    Math.cos(lat * RADIANS) * Math.cos(lng * RADIANS),
    Math.cos(lat * RADIANS) * Math.sin(lng * RADIANS),
    Math.sin(lat * RADIANS),
];

/**
 * Divides the area around `points` into the parts closest to each point.
 *
 * Every cell is built in a gnomonic projection centred on its own point. Great
 * circles are straight lines there, so a cell is exactly a disc cut by one
 * straight line per neighbour, and can never turn inside out.
 */
export const geoSpatialVoronoi = (
    points: FeatureCollection<Point>,
): FeatureCollection<Polygon | MultiPolygon> => {
    const vectors = points.features.map((x) =>
        toVector(x.geometry.coordinates),
    );

    return turf.featureCollection(
        points.features.map((site, index) =>
            determineCell(site, vectors[index], vectors),
        ),
    );
};

const determineCell = (
    site: Feature<Point>,
    center: Vector,
    vectors: Vector[],
): Feature<Polygon> => {
    const [lng, lat] = site.geometry.coordinates;
    const east: Vector = [-Math.sin(lng * RADIANS), Math.cos(lng * RADIANS), 0];
    const north: Vector = [
        -Math.sin(lat * RADIANS) * Math.cos(lng * RADIANS),
        -Math.sin(lat * RADIANS) * Math.sin(lng * RADIANS),
        Math.cos(lat * RADIANS),
    ];

    // Staying clear of the poles keeps longitudes unambiguous.
    const reach = Math.tan(
        Math.max(1, Math.min(MAX_REACH_DEGREES, 88 - Math.abs(lat))) * RADIANS,
    );
    let cell: [number, number][] = Array.from(
        { length: START_CORNERS },
        (_, i) => {
            const angle = (2 * Math.PI * i) / START_CORNERS;
            return [reach * Math.cos(angle), reach * Math.sin(angle)];
        },
    );

    const neighbours = vectors
        .map((vector) => ({
            vector,
            chord: Math.hypot(
                vector[0] - center[0],
                vector[1] - center[1],
                vector[2] - center[2],
            ),
        }))
        .filter((x) => x.chord > 1e-12) // The point itself and exact duplicates
        .sort((a, b) => a.chord - b.chord);

    for (const { vector, chord } of neighbours) {
        const furthestCorner = Math.atan(
            Math.max(...cell.map(([x, y]) => Math.hypot(x, y))),
        );
        // No later neighbour can be close enough to still cut the cell.
        if (2 * Math.asin(Math.min(1, chord / 2)) > 2 * furthestCorner) break;

        const a = dot(vector, east);
        const b = dot(vector, north);
        const limit = (chord * chord) / 2;
        cell = clip(cell, ([x, y]) => limit - a * x - b * y);
    }

    const ring: Position[] = [];
    cell.forEach((start, i) => {
        const end = cell[(i + 1) % cell.length];
        const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
        let position = 0;
        while (position < length) {
            const x = start[0] + ((end[0] - start[0]) * position) / length;
            const y = start[1] + ((end[1] - start[1]) * position) / length;
            position += Math.max(
                EDGE_STEP,
                EDGE_STEP_PER_DISTANCE * Math.hypot(x, y),
            );
            const scale = 1 / Math.sqrt(1 + x * x + y * y);
            const latitude = Math.asin(
                scale * (Math.sin(lat * RADIANS) + y * Math.cos(lat * RADIANS)),
            );
            const longitude = Math.atan2(
                x,
                Math.cos(lat * RADIANS) - y * Math.sin(lat * RADIANS),
            );
            ring.push([lng + longitude / RADIANS, latitude / RADIANS]);
        }
    });
    ring.push(ring[0]);

    return turf.polygon([ring], { site });
};

/** Keeps the part of a convex polygon where `side` is not negative. */
const clip = (
    polygon: [number, number][],
    side: (corner: [number, number]) => number,
) => {
    const result: [number, number][] = [];
    polygon.forEach((start, i) => {
        const end = polygon[(i + 1) % polygon.length];
        const startSide = side(start);
        const endSide = side(end);
        if (startSide >= 0) result.push(start);
        if (startSide >= 0 !== endSide >= 0) {
            const t = startSide / (startSide - endSide);
            result.push([
                start[0] + (end[0] - start[0]) * t,
                start[1] + (end[1] - start[1]) * t,
            ]);
        }
    });
    return result;
};
