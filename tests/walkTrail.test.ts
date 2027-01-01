import { describe, expect, it } from "vitest";

import { marksOf, sizesAt } from "@/lib/walkMarks";
import { snapped, streetNet } from "@/lib/walkSnap";
import { streetsQuery } from "@/lib/walkStreets";
import {
    smooth,
    type Spot,
    toSegment,
    type Trail,
    trailOf,
    visitsAt,
    waysOf,
    withoutStays,
} from "@/lib/walkTrail";

/** A walk through these corners with a position every 6 m, one a second. */
const walk = (corners: [number, number][], noise = 0): Spot[] => {
    let seed = 7;
    const shake = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed / 2147483647 - 0.5) * 2 * noise;
    };
    const spots: Spot[] = [];
    corners.forEach(([x, y], i) => {
        const [px, py] = corners[i - 1] ?? [x, y];
        const count = Math.max(1, Math.round(Math.hypot(x - px, y - py) / 6));
        for (let k = i ? 1 : count; k <= count; k++) {
            spots.push({
                x: px + ((x - px) * k) / count + shake(),
                y: py + ((y - py) * k) / count + shake(),
                t: spots.length,
            });
        }
    });
    return spots;
};
const total = (trail: Trail, times: (n: number) => boolean) =>
    trail.edges
        .filter((e) => times(e.times))
        .reduce((sum, e) => sum + e.length, 0);

describe("the net of a walk", () => {
    it("is one line, walked once", () => {
        const trail = trailOf([
            walk([
                [0, 0],
                [100, 0],
                [100, 80],
            ]),
        ]);
        expect(trail.stretches).toEqual([]);
        expect(trail.lines).toHaveLength(1);
        expect(total(trail, () => true)).toBeCloseTo(180, 0);
    });

    it("lays the way back on the way there, also with GPS noise", () => {
        for (const noise of [0, 3]) {
            const way = smooth(
                walk(
                    [
                        [0, 0],
                        [120, 0],
                        [0, 2],
                    ],
                    noise,
                ),
            );
            const trail = trailOf([way]);
            expect(trail.stretches).toHaveLength(1);
            expect(trail.stretches[0].times).toBe(2);
            // Turning round at the end is no visit of its own
            expect(total(trail, (n) => n === 2)).toBeGreaterThan(75);
            expect(total(trail, (n) => n === 2)).toBeLessThan(115);
            expect(total(trail, (n) => n > 0)).toBeLessThan(160);
        }
    });

    it("does not count standing still and turning on the spot", () => {
        const stay = Array.from({ length: 60 }, (_, i) => [
            60 + ((i * 7) % 11) - 5,
            ((i * 5) % 11) - 5,
        ]) as [number, number][];
        const spots = [
            ...walk([
                [0, 0],
                [60, 0],
            ]),
            ...stay.map(([x, y]) => ({ x, y, t: 50 })),
            ...walk([
                [66, 0],
                [120, 0],
            ]),
        ].map((s, i) => ({ ...s, t: i }));
        expect(trailOf([withoutStays(spots)]).stretches).toEqual([]);
        const turning = walk([
            [0, 0],
            [60, 0],
            [48, 0],
            [120, 0],
        ]);
        expect(trailOf([turning]).stretches).toEqual([]);
    });

    it("counts the same street of a loop, and nothing at a crossing", () => {
        const loop: [number, number][] = [
            [0, 0],
            [60, 0],
            [60, 60],
            [0, 60],
            [0, 0],
            [60, 0],
            [60, 60],
        ];
        const twice = trailOf([walk(loop)]);
        expect(twice.stretches).toHaveLength(1);
        expect(total(twice, (n) => n === 2)).toBeGreaterThan(100);
        const crossing = trailOf([
            walk([
                [0, 0],
                [100, 0],
                [100, 50],
                [50, 50],
                [50, -50],
            ]),
        ]);
        expect(crossing.stretches).toEqual([]);
    });

    it("keeps gaps apart and knows walks without times", () => {
        const ways = waysOf(
            [
                [0, 0],
                [0, 1],
                [0, 9, 1],
            ],
            (lat, lng) => ({ x: lng, y: lat }),
        );
        expect(ways.map((w) => w.length)).toEqual([2, 1]);
        expect(ways[0][0].t).toBeNull();
        expect(trailOf(ways).lines).toHaveLength(2);
    });

    it("tells the times of a place", () => {
        const trail = trailOf([
            walk([
                [0, 0],
                [120, 0],
                [0, 0],
            ]),
        ]);
        expect(visitsAt(trail, 50, 5, 10)).toHaveLength(2);
        expect(visitsAt(trail, 50, 30, 10)).toBeNull();
    });
});

describe("the stripes", () => {
    /** At about 0.4 m for a pixel. */
    const SIZES = sizesAt(18);
    const drawn = (corners: [number, number][], scale = 2.6) => {
        const trail = trailOf([walk(corners)]);
        const points = trail.nodes.map((n) => ({
            x: n.x * scale,
            y: n.y * scale,
        }));
        return { trail, points, ...marksOf(trail, points, SIZES) };
    };
    const shapes: Record<string, [number, number][]> = {
        "there and back round a corner": [
            [0, 0],
            [90, 0],
            [90, 90],
            [90, 0],
            [0, 0],
        ],
        "sharp bend": [
            [0, 0],
            [90, 0],
            [20, 40],
            [90, 0],
            [0, 0],
        ],
        "crossing of two": [
            [0, 0],
            [120, 0],
            [0, 0],
            [0, 60],
            [60, 60],
            [60, -80],
            [60, 60],
        ],
    };
    for (const [name, corners] of Object.entries(shapes)) {
        it(`stay in the line, apart and off others: ${name}`, () => {
            const { trail, points, stripes, chips } = drawn(corners);
            expect(stripes.length).toBeGreaterThan(8);
            expect(chips.length).toBeGreaterThan(0);
            const near = (x: number, y: number) =>
                Math.min(
                    ...trail.edges.map((e) =>
                        toSegment(x, y, points[e.a], points[e.b]),
                    ),
                );
            stripes.forEach(([ax, ay, bx, by], i) => {
                expect(near(ax, ay)).toBeLessThan(SIZES.core / 2);
                expect(near(bx, by)).toBeLessThan(SIZES.core / 2);
                for (const [cx, cy, dx, dy] of stripes.slice(i + 1)) {
                    const away = Math.hypot(
                        (ax + bx - cx - dx) / 2,
                        (ay + by - cy - dy) / 2,
                    );
                    expect(away).toBeGreaterThan(SIZES.pitch * 0.45);
                }
            });
            // Nothing on a junction
            trail.at.forEach((list, node) => {
                if (list.length < 3) return;
                for (const [ax, ay, bx, by] of stripes) {
                    const away = Math.hypot(
                        (ax + bx) / 2 - points[node].x,
                        (ay + by) / 2 - points[node].y,
                    );
                    expect(away).toBeGreaterThan(SIZES.pitch);
                }
            });
        });
    }

    it("count the visits in groups, between two bars", () => {
        const there: [number, number][] = [
            [0, 0],
            [120, 0],
        ];
        for (const times of [2, 3]) {
            const corners = [...Array(times)].flatMap((_, i) =>
                i % 2 ? [...there].reverse() : there,
            );
            const { trail, stripes, bars } = drawn(corners);
            expect(trail.stretches.map((x) => x.times)).toContain(times);
            const own = stripes.map(([ax, , bx]) => (ax + bx) / 2);
            own.sort((a, b) => a - b);
            const sizes: number[] = [];
            own.forEach((x, i) => {
                if (i && x - own[i - 1] < SIZES.pitch)
                    sizes[sizes.length - 1]++;
                else sizes.push(1);
            });
            expect(sizes.length).toBeGreaterThan(2);
            expect(sizes).toContain(times);
            expect(sizes).not.toContain(1);
            expect(bars.length).toBeGreaterThanOrEqual(2);
        }
    });

    it("leave the dot of the station free of numbers", () => {
        const { trail, points, chips } = drawn([
            [0, 0],
            [120, 0],
            [0, 0],
        ]);
        const [free] = marksOf(trail, points, SIZES, chips).chips;
        expect(Math.abs(free.x - chips[0].x)).toBeGreaterThan(15);
    });

    it("are left out from far away", () => {
        const trail = trailOf([
            walk([
                [0, 0],
                [90, 0],
                [0, 0],
            ]),
        ]);
        const marks = marksOf(trail, trail.nodes, sizesAt(14));
        expect(marks).toEqual({ stripes: [], bars: [], chips: [] });
        // Too short for a number, until one zooms in
        expect(
            marksOf(
                trail,
                trail.nodes.map((n) => ({ x: n.x / 7, y: n.y / 7 })),
                sizesAt(15),
            ).chips,
        ).toEqual([]);
    });
});

describe("streets", () => {
    const net = streetNet([
        [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 200, y: 0 },
        ],
        [
            { x: 100, y: 0 },
            { x: 100, y: 100 },
        ],
    ]);

    it("takes the way round the corner", () => {
        const way = walk(
            [
                [0, 5],
                [95, 5],
                [95, 90],
            ],
            2,
        );
        const laid = snapped(way, net);
        expect(laid.every((s) => s.on)).toBe(true);
        expect(laid.some((s) => s.x === 100 && s.y === 0)).toBe(true);
        for (const { x, y } of laid) {
            expect(Math.min(Math.abs(y), Math.abs(x - 100))).toBeLessThan(0.01);
        }
    });

    it("keeps the measured way across a square and without streets", () => {
        const way = walk([
            [10, 40],
            [80, 90],
        ]);
        expect(snapped(way, null)).toBe(way);
        expect(snapped(way, net).slice(0, 10)).toEqual(way.slice(0, 10));
    });

    it("asks for the same streets for the same zone", () => {
        expect(streetsQuery([6.1251, 49.6071, 6.1369, 49.6149])).toContain(
            "(49.606,6.124,49.616,6.138)",
        );
    });
});
