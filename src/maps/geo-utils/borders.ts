/**
 * What of the play area is closer to a border than a given distance, and what
 * is farther. A buffer around all border lines at once blocks a phone for up to
 * half a minute, so instead each zone is shrunk by the distance on its own:
 * what is left of it is exactly what lies farther away. Zones do not overlap,
 * so nothing has to be joined, and the page can react between any two.
 */
import Extent from "@arcgis/core/geometry/Extent.js";
import * as bufferOperator from "@arcgis/core/geometry/operators/bufferOperator.js";
import * as clipOperator from "@arcgis/core/geometry/operators/clipOperator.js";
import * as differenceOperator from "@arcgis/core/geometry/operators/differenceOperator.js";
import * as intersectionOperator from "@arcgis/core/geometry/operators/intersectionOperator.js";
import * as simplifyOperator from "@arcgis/core/geometry/operators/simplifyOperator.js";
import ArcPolygon from "@arcgis/core/geometry/Polygon.js";
import * as turf from "@turf/turf";
import type {
    Feature,
    FeatureCollection,
    MultiPolygon,
    Polygon,
} from "geojson";

import { breathe } from "@/lib/pinMove";

import { zoneWithin } from "./near";
import { planeAround, type Position } from "./plane";
import {
    type Box,
    boxOf,
    type Ring,
    shrinkRings,
    signedArea,
    thinOut,
} from "./shrink";

type Shape = Feature<Polygon | MultiPolygon>;

export interface BorderAreas {
    closer: Feature<MultiPolygon> | null;
    farther: Feature<MultiPolygon> | null;
}

/** Zones which cover the inside of `outline` without a gap. */
export interface Division {
    zones: Shape[];
    outline: Shape;
}

/** Any flat system in metres will do. */
const FLAT = { wkid: 32632 };

/**
 * How far lines may be moved to have fewer corners, in metres: before and
 * after shrinking, and where a corner is rounded.
 */
const TOLERANCE = { before: 4, after: 6, round: 0.5 };
/** A pin right on a border still leaves a strip along it. */
const MIN_DISTANCE = 5;
/** Longest stretch of work before the page may react. */
const SLICE_MS = 16;
/** Farthest from its middle that a play area may reach on the flat map. */
const MAX_REACH = 400_000;

const polygonsOf = ({ geometry }: Shape): Ring[][] =>
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;

const grow = ([w, s, e, n]: Box, by: number): Box => [
    w - by,
    s - by,
    e + by,
    n + by,
];
const touches = (a: Box, b: Box) =>
    a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
const covers = (a: Box, b: Box) =>
    a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && a[3] >= b[3];
const frame = ([w, s, e, n]: Box): Ring => [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
    [w, s],
];

/** With the inside of the ring on the left of its line, or on the right. */
const directed = (ring: Ring, left: boolean) =>
    signedArea(ring) > 0 === left ? ring : [...ring].reverse();

const isInside = ([x, y]: Position, ring: Ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, ay] = ring[i];
        const [bx, by] = ring[j];
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) {
            inside = !inside;
        }
    }
    return inside;
};
const isWithin = (at: Position, polygons: Ring[][]) =>
    polygons.some(
        ([outer, ...holes]) =>
            isInside(at, outer) && !holes.some((hole) => isInside(at, hole)),
    );

/** Whether a ring lies in another. They may touch, so not one corner decides. */
const liesIn = (ring: Ring, around: Ring) => {
    const corners = ring.length - 1;
    const step = Math.max(1, Math.floor(corners / 5));
    let votes = 0;
    for (let i = 0; i < corners && Math.abs(votes) < 2; i += step) {
        votes += isInside(ring[i], around) ? 1 : -1;
    }
    return votes > 0;
};

/** Cuts holes into polygons, each into the smallest one around it. */
export const cutHoles = (outer: Ring[], holes: Ring[]): Ring[][] => {
    const found = outer
        .map((ring) => ({
            rings: [ring],
            box: boxOf([ring]),
            size: Math.abs(signedArea(ring)),
        }))
        .sort((a, b) => a.size - b.size);
    for (const hole of holes) {
        const box = boxOf([hole]);
        const size = Math.abs(signedArea(hole));
        found
            .find(
                (x) =>
                    x.size > size &&
                    covers(x.box, box) &&
                    liesIn(hole, x.rings[0]),
            )
            ?.rings.push(hole);
    }
    return found.map((x) => x.rings);
};

/** A straight line on a map in degrees is slightly bent on the flat one. */
const LONGEST_LINE = 0.02;
const flatRing = (ring: Ring, toPlane: (at: Position) => Position): Ring => {
    const flat = [toPlane(ring[0])];
    for (let i = 1; i < ring.length; i++) {
        const [ax, ay] = ring[i - 1];
        const [bx, by] = ring[i];
        const count =
            Math.ceil(
                Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / LONGEST_LINE,
            ) || 1;
        for (let k = 1; k < count; k++) {
            flat.push(
                toPlane([
                    ax + ((bx - ax) * k) / count,
                    ay + ((by - ay) * k) / count,
                ]),
            );
        }
        flat.push(toPlane(ring[i]));
    }
    return flat;
};

/* Only where the play area ends within a zone */

const toArc = (rings: Ring[]) =>
    simplifyOperator.execute(
        new ArcPolygon({
            // Outer rings run the other way there
            rings: rings.map((ring) => [...ring].reverse()),
            spatialReference: FLAT,
        }),
    ) as ArcPolygon;
const fromArc = (shape: unknown): Ring[] =>
    ((shape as ArcPolygon | null)?.rings ?? []).map((ring) =>
        [...ring].reverse(),
    );
const clip = (shape: ArcPolygon, [xmin, ymin, xmax, ymax]: Box) =>
    clipOperator.execute(
        shape,
        new Extent({ xmin, ymin, xmax, ymax, spatialReference: FLAT }),
    );
const grouped = (rings: Ring[]) =>
    cutHoles(
        rings.filter((ring) => signedArea(ring) > 0),
        rings.filter((ring) => signedArea(ring) < 0),
    );

const shrink = (rings: Ring[], distance: number) =>
    shrinkRings(rings, distance, TOLERANCE.round) ??
    fromArc(
        bufferOperator.executeMany([toArc(rings)], [-distance], {
            maxDeviation: TOLERANCE.round,
        })[0],
    );

const directedAll = (polygons: Ring[][]) =>
    polygons.flatMap((rings) =>
        rings.map((ring, i) => directed(ring, i === 0)),
    );

const crosses = (a: Position, b: Position, c: Position, d: Position) => {
    const side = (p: Position, q: Position, r: Position) =>
        (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    return (
        side(a, b, c) > 0 !== side(a, b, d) > 0 &&
        side(c, d, a) > 0 !== side(c, d, b) > 0
    );
};

const CELL = 500;

/** Tells whether the edge of the play area runs through a polygon. */
const edgeOf = (area: Ring[][]) => {
    /** The lines of the edge by the cells they touch. */
    const grid = new Map<string, [Position, Position][]>();
    const cells = (a: Position, b: Position) => {
        const found: string[] = [];
        const right = Math.floor(Math.max(a[0], b[0]) / CELL);
        const top = Math.floor(Math.max(a[1], b[1]) / CELL);
        for (let x = Math.floor(Math.min(a[0], b[0]) / CELL); x <= right; x++) {
            for (
                let y = Math.floor(Math.min(a[1], b[1]) / CELL);
                y <= top;
                y++
            ) {
                found.push(`${x},${y}`);
            }
        }
        return found;
    };
    // Long lines in short steps, or they would touch too many cells
    const steps = (ring: Ring, use: (a: Position, b: Position) => void) => {
        for (let i = 1; i < ring.length; i++) {
            const [ax, ay] = ring[i - 1];
            const dx = ring[i][0] - ax;
            const dy = ring[i][1] - ay;
            const count = Math.ceil(Math.hypot(dx, dy) / CELL) || 1;
            const at = (k: number): Position =>
                k === count
                    ? ring[i]
                    : [ax + (dx * k) / count, ay + (dy * k) / count];
            for (let k = 1; k <= count; k++) use(at(k - 1), at(k));
        }
    };
    for (const ring of area.flat()) {
        steps(ring, (a, b) => {
            for (const key of cells(a, b)) {
                if (grid.has(key)) grid.get(key)!.push([a, b]);
                else grid.set(key, [[a, b]]);
            }
        });
    }
    return (rings: Ring[]) => {
        let split = false;
        for (const ring of rings) {
            steps(ring, (c, d) => {
                split ||= cells(c, d).some((key) =>
                    grid.get(key)?.some(([a, b]) => crosses(a, b, c, d)),
                );
            });
        }
        return split;
    };
};

/** The zones around the last play area, as they are the same every time. */
let flat:
    | { key: string; from: Division; zones: Ring[][]; outline: Ring[] }
    | undefined;

const flatten = async (
    division: Division,
    key: string,
    toPlane: (at: Position) => Position,
    pause: () => Promise<void>,
) => {
    if (flat?.key === key && flat.from.zones === division.zones) return flat;
    const ringsOf = (shape: Shape) =>
        directedAll(
            polygonsOf(shape).map((rings) =>
                rings.map((ring) =>
                    thinOut(flatRing(ring, toPlane), TOLERANCE.before),
                ),
            ),
        );
    const zones: Ring[][] = [];
    for (const zone of division.zones) {
        await pause();
        zones.push(ringsOf(zone));
    }
    const outline =
        division.zones[0] === division.outline
            ? zones[0]
            : ringsOf(division.outline);
    flat = { key, from: division, zones, outline };
    return flat;
};

/**
 * Splits the play area at `distance` metres from the nearest border. Null for
 * a play area too large for a flat map. Points within about 10 m of the line
 * may end up on either side.
 */
export const splitAtBorders = async (
    division: Division,
    distance: number,
    mapData: FeatureCollection<Polygon | MultiPolygon>,
    signal?: AbortSignal,
): Promise<BorderAreas | null> => {
    const [west, south, east, north] = turf.bbox(mapData);
    if (east - west > 20 || distance > MAX_REACH) return null;
    const center = [(west + east) / 2, (south + north) / 2];
    const { toPlane, fromPlane } = planeAround(center[0], center[1]);
    const area = mapData.features.flatMap((x) =>
        polygonsOf(x).map((rings) =>
            rings.map((ring) => flatRing(ring, toPlane)),
        ),
    );
    const areaBox = boxOf(area.flat());
    if (!areaBox.every((x) => Math.abs(x) < MAX_REACH)) return null;

    let start = Date.now();
    const pause = async () => {
        if (Date.now() - start >= SLICE_MS) {
            await breathe(signal);
            start = Date.now();
        }
        signal?.throwIfAborted();
    };
    const { zones, outline } = await flatten(
        division,
        center.join(),
        toPlane,
        pause,
    );

    const cut = Math.max(distance, MIN_DISTANCE);
    // Neighbours must never meet, however near the border is
    const after = Math.min(TOLERANCE.after, cut / 3);
    /** Borders farther off than this play no part. */
    const reach = grow(areaBox, 2 * cut + 1000);
    // What lies outside is one more zone
    const away = [frame(reach), ...outline.map((ring) => [...ring].reverse())];

    await pause();
    const isSplit = edgeOf(area);
    await pause();
    let whole: ArcPolygon | undefined;
    const farther: Ring[][] = [];
    /** Those which the edge of the play area cuts through. */
    const split: Ring[][] = [];
    /** The play area without parts which are wholly farther. */
    let rest = area;
    const inside: Ring[][] = [];
    for (let rings of [...zones, away]) {
        await pause();
        const box = boxOf(rings);
        if (!touches(grow(box, -cut), areaBox)) continue;
        if (rings === away && !covers(reach, boxOf(outline))) {
            rings = fromArc(
                differenceOperator.execute(
                    toArc([away[0]]),
                    toArc(outline),
                ) as any,
            );
        } else if (rings !== away && !covers(reach, box)) {
            rings = fromArc(clip(toArc(rings), reach));
        }
        // Even a circle of this size would vanish
        const size = rings.reduce((sum, ring) => sum + signedArea(ring), 0);
        if (size <= Math.PI * cut * cut) continue;
        const small = shrink(rings, cut);
        await pause();
        const left = small
            .map((ring) => thinOut(ring, after))
            .filter((ring) => ring.length > 3);
        for (const part of grouped(left)) {
            await pause();
            const box = boxOf(part);
            const around = rest.filter((rings) =>
                rings.some(
                    ([[x, y]]) =>
                        covers(box, [x, y, x, y]) && isWithin([x, y], [part]),
                ),
            );
            const isCut = isSplit(part);
            await pause();
            if (!isCut && around.length && around.every((x) => !x[1])) {
                // All of these, except for what the part leaves out
                rest = rest.filter((x) => !around.includes(x));
                const gaps = part
                    .slice(1)
                    .filter((ring) => isWithin(ring[0], around));
                farther.push(
                    ...cutHoles(
                        around.map(([outer]) => outer),
                        gaps,
                    ),
                );
                rest = [...rest, ...gaps.map((ring) => [ring])];
            } else if (isCut || around.length) {
                whole ??= toArc(directedAll(area));
                await pause();
                const near = clip(whole, grow(box, 10));
                const kept = grouped(
                    near
                        ? fromArc(
                              intersectionOperator.execute(
                                  toArc(part),
                                  near,
                              ) as any,
                          )
                        : [],
                );
                farther.push(...kept);
                split.push(...kept);
            } else if (isWithin(part[0][0], area)) {
                farther.push(part);
                inside.push(part);
            }
        }
    }

    if (split.length) {
        await pause();
        rest = grouped(
            fromArc(
                differenceOperator.execute(whole!, toArc(split.flat())) as any,
            ),
        );
    }
    await pause();
    // The outside of what is farther is the inside of what is closer
    const closer = cutHoles(
        [
            ...rest.map((rings) => rings[0]),
            ...inside.flatMap((rings) => rings.slice(1)),
        ],
        [
            ...rest.flatMap((rings) => rings.slice(1)),
            ...inside.map((rings) => rings[0]),
        ],
    );
    const feature = async (polygons: Ring[][]) => {
        const coordinates: Ring[][] = [];
        for (const rings of polygons) {
            const polygon: Ring[] = [];
            for (const ring of rings) {
                await pause();
                polygon.push(
                    directed(ring, polygon.length === 0).map(fromPlane),
                );
            }
            coordinates.push(polygon);
        }
        return coordinates.length ? turf.multiPolygon(coordinates) : null;
    };
    return { closer: await feature(closer), farther: await feature(farther) };
};

/** With fewer polygons in both areas, nothing is gained by going one by one. */
const MANY_PARTS = 20;
/** Degrees enlarged to about metres, as the grid of `edgeOf` expects. */
const SCALE = 1e5;

/**
 * What two areas share. One with many small parts, as shrunk zones are, is
 * taken apart: most of them lie wholly inside or outside of the other area.
 */
export const overlapOf = (a: Shape, b: Shape): Shape | null => {
    const [many, other] =
        polygonsOf(a).length >= polygonsOf(b).length ? [a, b] : [b, a];
    if (polygonsOf(many).length < MANY_PARTS) {
        return turf.intersect(turf.featureCollection([a, b]));
    }
    const enlarge = (rings: Ring[]) =>
        rings.map((ring) => ring.map(([x, y]) => [x * SCALE, y * SCALE]));
    const area = polygonsOf(other).map(enlarge);
    const isSplit = edgeOf(area);
    const kept: Ring[][] = [];
    for (const rings of polygonsOf(many)) {
        const part = enlarge(rings);
        const box = boxOf(part);
        if (
            isSplit(part) ||
            area.some((polygon) =>
                polygon.some(
                    ([[x, y]]) =>
                        covers(box, [x, y, x, y]) && isWithin([x, y], [part]),
                ),
            )
        ) {
            const left = zoneWithin(turf.polygon(rings), other);
            if (left) kept.push(...polygonsOf(left));
        } else if (isWithin(part[0][0], area)) {
            kept.push(rings);
        }
    }
    return kept.length ? turf.multiPolygon(kept) : null;
};
