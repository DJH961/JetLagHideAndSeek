/** Rings of polygons, on the flat map or in degrees. */
import type { Feature, MultiPolygon, Polygon } from "geojson";

import type { Position } from "./plane";
import { type Box, boxOf, type Ring, signedArea } from "./shrink";
import { atOnce, type Steps } from "./steps";

export type Shape = Feature<Polygon | MultiPolygon>;

export const polygonsOf = ({ geometry }: Shape): Ring[][] =>
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;

export const touches = (a: Box, b: Box) =>
    a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
export const covers = (a: Box, b: Box) =>
    a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && a[3] >= b[3];
export const isInside = ([x, y]: Position, ring: Ring) => {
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
export const crosses = (a: Position, b: Position, c: Position, d: Position) => {
    const side = (p: Position, q: Position, r: Position) =>
        (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    return (
        side(a, b, c) > 0 !== side(a, b, d) > 0 &&
        side(c, d, a) > 0 !== side(c, d, b) > 0
    );
};

/** Whether a ring lies in another. They may touch, so not one corner decides. */
export const liesIn = (ring: Ring, around: Ring) => {
    const corners = ring.length - 1;
    const step = Math.max(1, Math.floor(corners / 5));
    let votes = 0;
    for (let i = 0; i < corners && Math.abs(votes) < 2; i += step) {
        votes += isInside(ring[i], around) ? 1 : -1;
    }
    return votes > 0;
};

/** Cuts holes into polygons, each into the smallest one around it. */
export function* cutHoleSteps(outer: Ring[], holes: Ring[]): Steps<Ring[][]> {
    const found = outer
        .map((ring) => ({
            rings: [ring],
            box: boxOf([ring]),
            size: Math.abs(signedArea(ring)),
        }))
        .sort((a, b) => a.size - b.size);
    for (const hole of holes) {
        yield;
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
}

export const cutHoles = (outer: Ring[], holes: Ring[]) =>
    atOnce(cutHoleSteps(outer, holes));
