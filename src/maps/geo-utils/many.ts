/**
 * Distances to and areas around thousands of places, lakes and rivers. Takes
 * seconds: use it through `heavy`. On a
 * flat map, which is exact enough up to a few hundred km and far faster than
 * the way around the globe in `operators.ts`.
 */
import * as bufferOperator from "@arcgis/core/geometry/operators/bufferOperator.js";
import * as unionOperator from "@arcgis/core/geometry/operators/unionOperator.js";
import * as geometryJsonUtils from "@arcgis/core/geometry/support/jsonUtils.js";
import * as turf from "@turf/turf";
import type { Feature, Geometry, MultiPolygon, Polygon } from "geojson";
import _ from "lodash";

import { overlapOf } from "./overlap";
import { planeAround, type Position } from "./plane";
import { cutHoles, isInside, type Shape } from "./rings";
import { signedArea } from "./shrink";

/** Shapes which are widened at once. */
const CHUNK = 100;
/**
 * How far the edge may be off, as a share of the distance. An answer is called
 * close at 2 %, so the two never disagree on a clear one.
 */
const DEVIATION = 0.008;

interface Flat {
    points: Position[];
    lines: Position[][];
    /** Each with its holes; the corners are closed. */
    areas: Position[][][];
}

const flatten = (
    features: Feature<any>[],
    toPlane: (p: Position) => Position,
): Flat => {
    const flat: Flat = { points: [], lines: [], areas: [] };
    const line = (x: Position[]) => x.map(toPlane);
    const add = (geometry: Geometry) => {
        switch (geometry.type) {
            case "Point":
                flat.points.push(toPlane(geometry.coordinates));
                break;
            case "MultiPoint":
                flat.points.push(...line(geometry.coordinates));
                break;
            case "LineString":
                flat.lines.push(line(geometry.coordinates));
                break;
            case "MultiLineString":
                flat.lines.push(...geometry.coordinates.map(line));
                break;
            case "Polygon":
                flat.areas.push(geometry.coordinates.map(line));
                break;
            case "MultiPolygon":
                flat.areas.push(
                    ...geometry.coordinates.map((x) => x.map(line)),
                );
                break;
            case "GeometryCollection":
                geometry.geometries.forEach(add);
        }
    };
    features.forEach((x) => add(x.geometry));
    return flat;
};

/** Metres from the middle of the flat map to the nearest shape. */
const nearest = ({ points, lines, areas }: Flat) => {
    if (areas.some(([shell, ...holes]) => isIn([0, 0], shell, holes))) return 0;
    let least = Infinity;
    for (const [x, y] of points) least = Math.min(least, Math.hypot(x, y));
    for (const line of [...lines, ...areas.flat()]) {
        for (let i = 1; i < line.length; i++) {
            const [ax, ay] = line[i - 1];
            const dx = line[i][0] - ax;
            const dy = line[i][1] - ay;
            const size = dx * dx + dy * dy;
            const t = size
                ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / size))
                : 0;
            least = Math.min(least, Math.hypot(ax + t * dx, ay + t * dy));
        }
    }
    return least;
};

const isIn = (p: Position, shell: Position[], holes: Position[][]) =>
    isInside(p as any, shell as any) &&
    !holes.some((x) => isInside(p as any, x as any));

export const metresToNearest = (
    features: Feature<any>[],
    { lat, lng }: { lat: number; lng: number },
) => nearest(flatten(features, planeAround(lng, lat).toPlane));

/**
 * All within as many metres of one of the shapes as `at` is, or within `reach`;
 * null for none.
 */
export const asNearAs = (
    features: Feature<any>[],
    at: { lat: number; lng: number },
    reach?: number,
): Feature<MultiPolygon> | null => {
    const { toPlane, fromPlane } = planeAround(at.lng, at.lat);
    const flat = flatten(features, toPlane);
    const metres = reach ?? nearest(flat);
    if (!Number.isFinite(metres) || metres < 1) return null;
    // Such a detail is lost in the rounded edge anyway
    const detail = metres * DEVIATION;
    const thin = (line: Position[]) => {
        const simple = turf.simplify(turf.lineString(line), {
            tolerance: detail,
        }).geometry.coordinates;
        return simple.length > 1 ? simple : line;
    };
    // A pond becomes its outline, or a line across it
    const thinArea = (rings: Position[][]) => {
        const [shell, ...holes] = rings.map(thin);
        return shell.length > 3
            ? { rings: [shell, ...holes.filter((x) => x.length > 3)] }
            : { paths: [shell] };
    };
    const shapes = [
        ..._.chunk(_.sortBy(flat.points, "0"), CHUNK).map((points) => ({
            x: points[0][0],
            json: { points } as object,
        })),
        ...flat.lines.map(thin).map((line) => ({
            x: line[0][0],
            json: { paths: [line] },
        })),
        ...flat.areas.map((rings) => ({
            x: rings[0][0][0],
            json: thinArea(rings),
        })),
    ];
    // Side by side, so that each part becomes simple before all are joined
    const sorted = _.sortBy(shapes, "x");
    const parts: unknown[] = [];
    for (const part of _.chunk(sorted, flat.points.length ? 1 : CHUNK)) {
        const buffered = bufferOperator.executeMany(
            part.map(({ json }) =>
                geometryJsonUtils.fromJSON({
                    ...json,
                    spatialReference: { wkid: 3857 },
                }),
            ) as any,
            part.map(() => metres),
            { union: true, maxDeviation: Math.max(1, metres * DEVIATION) },
        )[0];
        if (buffered) parts.push(buffered);
    }
    const joined = unionOperator.executeMany(parts as any) as {
        rings?: Position[][];
    } | null;
    const rings = joined?.rings ?? [];
    if (!rings.length) return null;
    const area = (ring: Position[]) => signedArea(ring as any);
    const largest = rings.reduce(
        (max, x) => (Math.abs(area(x)) > Math.abs(max) ? area(x) : max),
        0,
    );
    const isOutline = (x: Position[]) => area(x) > 0 === largest > 0;
    const back = (x: Position[]) => x.map(fromPlane);
    return turf.multiPolygon(
        cutHoles(
            rings.filter(isOutline).map(back) as any,
            rings.filter((x) => !isOutline(x)).map(back) as any,
        ) as Position[][][],
    );
};

/**
 * The parts of the play area which are nearer to one of the shapes than `at`,
 * and those which are farther.
 */
export const splitByDistance = (
    features: Feature<any>[],
    at: { lat: number; lng: number },
    area: Shape,
) => {
    const near = asNearAs(features, at);
    // Right at one of them, where nobody is nearer
    if (!near) return { closer: null, further: area };
    return {
        closer: overlapOf(area, near),
        further: overlapOf(area, everythingBut(near)),
    };
};

/**
 * How far a place is from the next country: the second nearest of `lands`, as
 * the nearest is its own. On water which is nobody's it is the same measure.
 */
export const metresToForeign = (
    lands: Feature<any>[],
    at: { lat: number; lng: number },
) => _.sortBy(lands.map((land) => metresToNearest([land], at)))[1] ?? Infinity;

/** The parts of the play area nearer to the next country than `at`. */
export const splitByForeign = (
    lands: Feature<any>[],
    at: { lat: number; lng: number },
    area: Shape,
) => {
    const metres = metresToForeign(lands, at);
    if (!Number.isFinite(metres) || metres < 1) {
        return { closer: null, further: area };
    }
    // Near to two of them: one's own, and the next
    const near = lands.map((land) => asNearAs([land], at, metres));
    const both = near.flatMap((one, i) =>
        near.slice(i + 1).flatMap((other) => {
            const shared = one && other && overlapOf(one, other);
            const part = shared && overlapOf(area, shared);
            return part ? [part as Feature<Polygon | MultiPolygon>] : [];
        }),
    );
    if (!both.length) return { closer: null, further: area };
    const closer =
        both.length > 1 ? turf.union(turf.featureCollection(both))! : both[0];
    const further = turf.difference(
        turf.featureCollection([area as typeof closer, closer]),
    );
    return { closer, further };
};

const WORLD = [
    [-180, -90],
    [180, -90],
    [180, 90],
    [-180, 90],
    [-180, -90],
];
const everythingBut = ({ geometry }: Feature<MultiPolygon>) =>
    turf.multiPolygon(
        cutHoles(
            [WORLD, ...geometry.coordinates.flatMap((x) => x.slice(1))],
            geometry.coordinates.map((x) => x[0]),
        ) as Position[][][],
    );
