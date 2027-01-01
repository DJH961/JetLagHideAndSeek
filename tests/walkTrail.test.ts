import { describe, expect, it } from "vitest";

import { curvesOf, marksOf, sizesAt } from "@/lib/walkMarks";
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

/** How often the parts walked more than once were walked, along the lines. */
const repeats = ({ strokes, edges }: Trail) =>
    strokes.flatMap((stroke) =>
        stroke.edges
            .map((id) => edges[id].times)
            .filter((n, i, all) => n > 1 && n !== all[i - 1]),
    );

describe("the net of a walk", () => {
    it("is one line, walked once", () => {
        const trail = trailOf([
            walk([
                [0, 0],
                [100, 0],
                [100, 80],
            ]),
        ]);
        expect(repeats(trail)).toEqual([]);
        expect(trail.lines).toHaveLength(1);
        // A measured corner gets round, which takes a few metres
        expect(total(trail, () => true)).toBeGreaterThan(174);
        expect(total(trail, () => true)).toBeLessThan(181);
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
            expect(repeats(trail)).toEqual([2]);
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
        expect(repeats(trailOf([withoutStays(spots)]))).toEqual([]);
        const turning = walk([
            [0, 0],
            [60, 0],
            [48, 0],
            [120, 0],
        ]);
        expect(repeats(trailOf([turning]))).toEqual([]);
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
        expect(repeats(twice)).toEqual([2]);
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
        expect(repeats(crossing)).toEqual([]);
        // Two lines which cross, each straight on
        expect(crossing.at.filter((list) => list.length > 2)).toHaveLength(1);
        const inLines = crossing.strokes.flatMap((x) => x.edges);
        expect(new Set(inLines).size).toBe(inLines.length);
        expect(inLines).toHaveLength(
            crossing.edges.filter((e) => e.times > 0).length,
        );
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

describe("the lines on the map", () => {
    /** At about 0.4 m for a pixel. */
    const SIZES = sizesAt(18);
    type Point = { x: number; y: number };
    const drawn = (
        corners: [number, number][],
        { scale = 2.6, sizes = SIZES, dots = [] as Point[] } = {},
    ) => {
        const trail = trailOf([walk(corners)]);
        const points = trail.nodes.map((n) => ({
            x: n.x * scale,
            y: n.y * scale,
        }));
        const curves = curvesOf(trail, points, sizes);
        const marks = marksOf(trail, curves, sizes, dots);
        return { trail, points, curves, ...marks };
    };
    const there: [number, number][] = [
        [0, 0],
        [120, 0],
    ];
    const often = (times: number) =>
        [...Array(times)].flatMap((_, i) =>
            i % 2 ? [...there].reverse() : there,
        );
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
        it(`are parted inside, and plain at junctions: ${name}`, () => {
            const { trail, points, curves, lanes, chips } = drawn(corners);
            expect(lanes.length).toBeGreaterThan(0);
            expect(chips.length).toBeGreaterThan(0);
            for (const { x, y } of lanes.flat()) {
                const away = curves.flatMap(({ points: line }) =>
                    line.slice(1).map((b, i) => toSegment(x, y, line[i], b)),
                );
                expect(Math.min(...away)).toBeLessThan(SIZES.core / 2);
            }
            trail.at.forEach((list, node) => {
                if (list.length < 3) return;
                const { x, y } = points[node];
                for (const line of lanes) {
                    line.slice(1).forEach((b, i) => {
                        expect(toSegment(x, y, line[i], b)).toBeGreaterThan(
                            SIZES.core * 0.8,
                        );
                    });
                }
            });
        });
    }

    it("keep the place of every point in round corners", () => {
        const { points, curves, trail } = drawn([
            [0, 0],
            [60, 0],
            [60, 60],
        ]);
        const [curve] = curves;
        const places = trail.strokes[0].nodes.map((_, i) => curve.placeOf(i));
        expect(places[0]).toBe(0);
        expect(places[places.length - 1]).toBeCloseTo(curve.length, 3);
        places.slice(1).forEach((s, i) => {
            expect(s).toBeGreaterThanOrEqual(places[i]);
        });
        // Cut a little inside the corner, never far from the way
        expect(curve.length).toBeLessThan(120 * 2.6);
        expect(curve.length).toBeGreaterThan(112 * 2.6);
        expect(curve.points.length).toBeLessThan(points.length);
    });

    it("have one fine line for twice and two for three times", () => {
        for (const times of [2, 3]) {
            const { trail, lanes, bars, chips } = drawn(often(times));
            expect(repeats(trail)).toContain(times);
            expect(chips.map((x) => x.times)).toContain(times);
            // Beside the number, where the part is the same on both sides
            const { x } = chips.find((c) => c.times === times)!;
            const across = lanes.filter((line) => {
                const xs = line.map((p) => p.x);
                return Math.min(...xs) < x + 20 && Math.max(...xs) > x + 20;
            });
            expect(across).toHaveLength(times - 1);
            expect(bars.length).toBeGreaterThanOrEqual(2);
        }
    });

    it("leave the dot of the station free of numbers", () => {
        const { chips } = drawn(often(2));
        const [free] = drawn(often(2), { dots: chips }).chips;
        expect(Math.abs(free.x - chips[0].x)).toBeGreaterThan(14);
    });

    it("are plain from far away", () => {
        const { lanes, bars, chips } = drawn(often(2), { sizes: sizesAt(14) });
        expect([lanes, bars, chips]).toEqual([[], [], []]);
        // Too short for a number, until one zooms in
        const near = { scale: 1 / 14, sizes: sizesAt(15) };
        expect(drawn(often(2), near).chips).toEqual([]);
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
