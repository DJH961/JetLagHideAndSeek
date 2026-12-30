/**
 * Which of several shapes (countries, seas, islands) is the nearest, for one
 * place and as an area on the map.
 */
import * as turf from "@turf/turf";
import type { Feature, MultiPolygon, Polygon, Position } from "geojson";

export interface Shape {
    name: string;
    polygons: Position[][][];
}
export type Box = [number, number, number, number];
type Area = Feature<Polygon | MultiPolygon>;
type Spot = { lat: number; lng: number };

const RAD = Math.PI / 180;
const KM = 6371;
/** Parts of the longer side of the box which are compared. */
const CELLS = 64;

const kmBetween = (a: Spot, lng: number, lat: number) => {
    const h =
        Math.sin(((lat - a.lat) * RAD) / 2) ** 2 +
        Math.cos(a.lat * RAD) *
            Math.cos(lat * RAD) *
            Math.sin(((lng - a.lng) * RAD) / 2) ** 2;
    return 2 * KM * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** From a place to a line between two corners, in km. */
const toLine = (at: Spot, x1: number, y1: number, x2: number, y2: number) => {
    const scale = Math.cos(at.lat * RAD);
    const ax = (x1 - at.lng) * scale;
    const ay = y1 - at.lat;
    const dx = (x2 - x1) * scale;
    const dy = y2 - y1;
    const size = dx * dx + dy * dy;
    const t = size ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / size)) : 0;
    return kmBetween(at, x1 + (x2 - x1) * t, y1 + dy * t);
};

const isIn = (rings: Position[][], { lat, lng }: Spot) => {
    let inside = false;
    for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [x1, y1] = ring[i];
            const [x2, y2] = ring[j];
            if (
                y1 > lat !== y2 > lat &&
                lng < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1
            ) {
                inside = !inside;
            }
        }
    }
    return inside;
};

export const covers = (shape: Shape, at: Spot) =>
    shape.polygons.some((rings) => isIn(rings, at));

const known = new WeakMap<Shape, Float64Array>();

/** Its border as [lng, lat, lng, lat] over and over. */
const linesOf = (shape: Shape) => {
    const before = known.get(shape);
    if (before) return before;
    const lines: number[] = [];
    for (const rings of shape.polygons) {
        for (const ring of rings) {
            for (let i = 1; i < ring.length; i++) {
                lines.push(
                    ring[i - 1][0],
                    ring[i - 1][1],
                    ring[i][0],
                    ring[i][1],
                );
            }
        }
    }
    const kept = Float64Array.from(lines);
    known.set(shape, kept);
    return kept;
};

const toOne = (lines: Float64Array, i: number, at: Spot) =>
    toLine(at, lines[i], lines[i + 1], lines[i + 2], lines[i + 3]);

const toLines = (lines: Float64Array, at: Spot) => {
    let least = Infinity;
    for (let i = 0; i < lines.length; i += 4) {
        const away = toOne(lines, i, at);
        if (away < least) least = away;
    }
    return least;
};

/** The lines which can be the nearest one somewhere within `radius` of `at`. */
const linesNear = (lines: Float64Array, at: Spot, radius: number) => {
    const away = new Float64Array(lines.length / 4);
    let least = Infinity;
    for (let n = 0; n < away.length; n++) {
        away[n] = toOne(lines, n * 4, at);
        if (away[n] < least) least = away[n];
    }
    const kept: number[] = [];
    for (let n = 0; n < away.length; n++) {
        if (away[n] > least + 2 * radius + 0.1) continue;
        for (let k = 0; k < 4; k++) kept.push(lines[n * 4 + k]);
    }
    return Float64Array.from(kept);
};

/** As `isIn`, from lines alone: those which cross this latitude. */
const crossed = (lines: Float64Array, { lat, lng }: Spot) => {
    let inside = false;
    for (let i = 0; i < lines.length; i += 4) {
        const y1 = lines[i + 1];
        const y2 = lines[i + 3];
        if (y1 > lat === y2 > lat) continue;
        const x1 = lines[i];
        if (lng < ((lines[i + 2] - x1) * (lat - y1)) / (y2 - y1) + x1) {
            inside = !inside;
        }
    }
    return inside;
};

interface Grid {
    columns: number;
    rows: number;
    points: Position[];
}

/** Points of the grid which are worked out together. */
const BLOCK = 8;

/**
 * For each point of the grid how far the shape is, in km; negative inside of
 * it. A coast can have 100,000 lines, so each step leaves only those which can
 * matter to the next one.
 */
const distances = (
    shape: Shape,
    { columns, rows, points }: Grid,
    middle: Spot,
    radius: number,
) => {
    const all = linesOf(shape);
    const near = linesNear(all, middle, radius);
    const south = points[0][1];
    const north = points[points.length - 1][1];
    const level: number[] = [];
    for (let i = 0; i < all.length; i += 4) {
        const [y1, y2] = [all[i + 1], all[i + 3]];
        if (Math.max(y1, y2) < south || Math.min(y1, y2) > north) continue;
        for (let k = 0; k < 4; k++) level.push(all[i + k]);
    }
    const crossing = Float64Array.from(level);
    const spot = (i: number, j: number): Spot => {
        const [lng, lat] = points[j * columns + i];
        return { lat, lng };
    };
    const result = new Array<number>(points.length);
    for (let top = 0; top < rows; top += BLOCK) {
        for (let left = 0; left < columns; left += BLOCK) {
            const right = Math.min(columns, left + BLOCK) - 1;
            const bottom = Math.min(rows, top + BLOCK) - 1;
            const [a, b] = [spot(left, top), spot(right, bottom)];
            const centre = {
                lat: (a.lat + b.lat) / 2,
                lng: (a.lng + b.lng) / 2,
            };
            const reach = Math.max(
                kmBetween(centre, a.lng, a.lat),
                kmBetween(centre, b.lng, b.lat),
            );
            const lines = linesNear(near, centre, reach);
            // Without a border in it, all of the block is on one side
            const whole = toLines(lines, centre) > reach + 0.1;
            const inside = whole && crossed(crossing, centre);
            for (let j = top; j <= bottom; j++) {
                for (let i = left; i <= right; i++) {
                    const at = spot(i, j);
                    const km = toLines(lines, at);
                    const isInside = whole ? inside : crossed(crossing, at);
                    result[j * columns + i] = isInside ? -km : km;
                }
            }
        }
    }
    return result;
};

/** With `foreign`, the one the place lies in does not count. */
export const nearestShape = (
    shapes: Shape[],
    at: Spot,
    foreign = false,
): { shape: Shape; km: number } | null => {
    let best: { shape: Shape; km: number } | null = null;
    for (const shape of shapes) {
        const inside = covers(shape, at);
        if (inside && !foreign) return { shape, km: 0 };
        if (inside) continue;
        const km = toLines(linesOf(shape), at);
        if (!best || km < best.km) best = { shape, km };
    }
    return best;
};

/** Only the polygons near the box, so that the map has less to work out. */
const clipped = (shape: Shape, box: Box): Area | null => {
    const [west, south, east, north] = box;
    const near = shape.polygons.filter((rings) => {
        const [w, s, e, n] = turf.bbox(turf.polygon(rings));
        return w <= east && e >= west && s <= north && n >= south;
    });
    if (near.length === 0) return null;
    const found = turf.bboxClip(turf.multiPolygon(near), box) as Area;
    const polygons = (
        found.geometry.type === "Polygon"
            ? [found.geometry.coordinates]
            : found.geometry.coordinates
    ).filter((rings) => rings[0]?.length > 3);
    // Clipping can leave edges on top of each other
    return polygons.length
        ? ((turf.union(
              turf.featureCollection([
                  turf.multiPolygon(polygons),
                  turf.multiPolygon(polygons),
              ]),
          ) as Area | null) ?? null)
        : null;
};

const join = (parts: (Area | null)[]): Area | null => {
    const all = parts.filter((x): x is Area => !!x);
    if (all.length < 2) return all[0] ?? null;
    return turf.union(turf.featureCollection(all as any)) as Area | null;
};

/** Where `values` of the grid are at least 0. */
const positive = (points: Position[], values: number[]): Area | null => {
    const bands = turf.isobands(
        turf.featureCollection(
            points.map((p, i) => turf.point(p, { v: values[i] })),
        ),
        [0, 1e9],
        { zProperty: "v" },
    );
    return join(
        bands.features.filter((f) => f.geometry.coordinates.length) as Area[],
    );
};

/**
 * The part of the box where the same shape is the nearest as at `pin`. Close
 * to `exact` shapes it follows their own borders.
 */
export const nearestRegion = (
    shapes: Shape[],
    box: Box,
    pin: Spot,
    { foreign = false, exact = false } = {},
): Area | null => {
    const chosen = nearestShape(shapes, pin, foreign)?.shape;
    if (!chosen) return null;

    const [west, south, east, north] = box;
    const middle = { lat: (south + north) / 2, lng: (west + east) / 2 };
    const radius = Math.max(
        ...[south, north].map((lat) => kmBetween(middle, west, lat)),
    );
    const away = shapes.map((shape) => {
        const km = covers(shape, middle) ? 0 : toLines(linesOf(shape), middle);
        return { shape, km };
    });
    // Whatever is farther than this cannot be the nearest anywhere in the box;
    // the second one, as the own country may be left out
    const sorted = away.map((x) => x.km).sort((a, b) => a - b);
    const reach = (sorted[1] ?? sorted[0]) + 2 * radius + 1;
    const near = away.filter((x) => x.km <= reach || x.shape === chosen);

    const wide = (east - west) * Math.cos(middle.lat * RAD);
    const high = north - south;
    const step = Math.max(wide, high) / CELLS;
    const columns = Math.max(2, Math.ceil(wide / step)) + 1;
    const rows = Math.max(2, Math.ceil(high / step)) + 1;
    const points: Position[] = [];
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < columns; i++) {
            points.push([
                west + ((east - west) * i) / (columns - 1),
                south + ((north - south) * j) / (rows - 1),
            ]);
        }
    }
    const grid = { columns, rows, points };
    const grids = new Map(
        near.map(({ shape }) => [
            shape,
            distances(shape, grid, middle, radius),
        ]),
    );
    const own = grids.get(chosen)!;
    const nearer = (without: Shape | null) =>
        positive(
            points,
            own.map((km, i) => {
                let other = Infinity;
                for (const [shape, all] of grids) {
                    if (shape !== chosen && shape !== without) {
                        other = Math.min(other, all[i]);
                    }
                }
                return Math.min(other, 2 * reach) - km;
            }),
        );

    if (foreign) {
        // In each country the others are compared, without itself
        const homes = near
            .filter(({ shape }) => shape !== chosen)
            .map(({ shape }) => ({ shape, area: clipped(shape, box) }))
            .filter((x) => x.area);
        const parts = homes.map(({ shape, area }) => {
            const part = nearer(shape);
            return (
                part &&
                (turf.intersect(
                    turf.featureCollection([part, area!]) as any,
                ) as Area | null)
            );
        });
        // At sea and in gaps between two borders there is no own country
        const land = join([...homes.map((x) => x.area), clipped(chosen, box)]);
        const open = nearer(null);
        const gaps =
            open && land
                ? (turf.difference(
                      turf.featureCollection([open, land]) as any,
                  ) as Area | null)
                : open;
        return join([...parts, gaps]);
    }
    const region = nearer(null);
    if (!exact) return region;
    const others = join(
        near
            .filter(({ shape }) => shape !== chosen)
            .map(({ shape }) => clipped(shape, box)),
    );
    const free =
        region && others
            ? (turf.difference(
                  turf.featureCollection([region, others]) as any,
              ) as Area | null)
            : region;
    return join([free, clipped(chosen, box)]);
};
