import * as L from "leaflet";

import type { Area } from "@/maps/engine";

const HEIGHT = 22;
const STEP = 14;

/** The width of a label showing this text. */
export const labelWidth = (text: string) =>
    Math.max(HEIGHT, text.length * 7.5 + 14);

/** The area's rings in screen pixels, with detail below 2 px left out. */
export const screenRings = (map: L.Map, area: Area): L.Point[][] => {
    const { geometry } = area;
    const polygons =
        geometry.type === "Polygon"
            ? [geometry.coordinates]
            : geometry.coordinates;
    return polygons.flatMap((rings) =>
        rings.map((ring) =>
            L.LineUtil.simplify(
                ring.map(([lng, lat]) =>
                    map.latLngToContainerPoint([lat, lng]),
                ),
                2,
            ),
        ),
    );
};

/** Even-odd rule, which also leaves out holes. */
const inside = (rings: L.Point[][], x: number, y: number) => {
    let result = false;
    for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[i];
            const b = ring[j];
            if (
                a.y > y !== b.y > y &&
                x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x
            ) {
                result = !result;
            }
        }
    }
    return result;
};

const squaredDistance = (rings: L.Point[][], p: L.Point) => {
    let best = Infinity;
    for (const ring of rings) {
        for (let i = 1; i < ring.length; i++) {
            const a = ring[i - 1];
            const dx = ring[i].x - a.x;
            const dy = ring[i].y - a.y;
            const length = dx * dx + dy * dy;
            const t = length
                ? Math.max(
                      0,
                      Math.min(
                          1,
                          ((p.x - a.x) * dx + (p.y - a.y) * dy) / length,
                      ),
                  )
                : 0;
            const ex = a.x + t * dx - p.x;
            const ey = a.y + t * dy - p.y;
            best = Math.min(best, ex * ex + ey * ey);
        }
    }
    return best;
};

/**
 * The visible spot inside the area with the most room around it where a label
 * of this width fits, clear of `obstacles`. Null when there is none.
 */
export const findLabelSpot = (
    rings: L.Point[][],
    width: number,
    view: L.Bounds,
    obstacles: L.Bounds[],
): L.Point | null => {
    const min = view.min!;
    const max = view.max!;
    const half = L.point(width / 2, HEIGHT / 2);
    const all = rings.flat();
    if (all.length === 0) return null;
    const own = L.bounds(all);
    let best: L.Point | null = null;
    let room = 0;

    for (
        let x = Math.max(min.x, own.min!.x) + half.x;
        x <= Math.min(max.x, own.max!.x) - half.x;
        x += STEP
    ) {
        for (
            let y = Math.max(min.y, own.min!.y) + half.y;
            y <= Math.min(max.y, own.max!.y) - half.y;
            y += STEP
        ) {
            const center = L.point(x, y);
            const box = L.bounds(center.subtract(half), center.add(half));
            if (obstacles.some((other) => other.intersects(box))) continue;
            const corners = [
                [x, y],
                [x - half.x, y - half.y],
                [x + half.x, y - half.y],
                [x - half.x, y + half.y],
                [x + half.x, y + half.y],
            ];
            if (!corners.every(([cx, cy]) => inside(rings, cx, cy))) continue;
            const distance = squaredDistance(rings, center);
            if (distance > room) {
                room = distance;
                best = center;
            }
        }
    }
    return best;
};
