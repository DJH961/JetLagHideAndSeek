import * as turf from "@turf/turf";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    (globalThis as any).caches = {
        open: async () => ({
            match: async () => undefined,
            put: async () => {},
            delete: async () => true,
            keys: async () => [],
        }),
    };
});

import { possibleAnswers } from "@/maps/answers";
import { combineAreas, computeQuestionArea, maskOf } from "@/maps/engine";
import { arcDistance, overlapOf, splitAtBorders } from "@/maps/geo-utils";
import { planeAround } from "@/maps/geo-utils/plane";
import { shrinkRings, signedArea } from "@/maps/geo-utils/shrink";
import {
    luxembourgBorders,
    luxembourgDivision,
    luxembourgZoneById,
} from "@/maps/luxembourgZones";
import { createSharedMemo } from "@/maps/questions/memo";
import { questionSchema } from "@/maps/schema";

/** Metres from the line within which a place may end up on either side. */
const MARGIN = 11;

/** The same numbers in every run. */
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const placesIn = (area: any, count: number) => {
    const [w, s, e, n] = turf.bbox(area);
    const found: number[][] = [];
    while (found.length < count) {
        const at = [w + random() * (e - w), s + random() * (n - s)];
        if (turf.booleanPointInPolygon(at, area)) found.push(at);
    }
    return found;
};

/** Exact distances in metres, by going through all lines. */
const distanceTo = (lines: number[][][]) => {
    const { toPlane } = planeAround(...(lines[0][0] as [number, number]));
    const flat = lines.map((line) => line.map(toPlane));
    return (at: number[]) => {
        const [x, y] = toPlane(at);
        let nearest = Infinity;
        for (const line of flat) {
            for (let i = 1; i < line.length; i++) {
                const [ax, ay] = line[i - 1];
                const dx = line[i][0] - ax;
                const dy = line[i][1] - ay;
                const t = Math.max(
                    0,
                    Math.min(
                        1,
                        ((x - ax) * dx + (y - ay) * dy) /
                            (dx * dx + dy * dy || 1),
                    ),
                );
                nearest = Math.min(
                    nearest,
                    Math.hypot(x - ax - t * dx, y - ay - t * dy),
                );
            }
        }
        return nearest;
    };
};

const holds = (area: any, at: number[]) =>
    !!area && turf.booleanPointInPolygon(at, area);
const size = (area: any) => (area ? turf.area(area) : 0);

const expectRight = (
    { closer, farther }: { closer: any; farther: any },
    distance: number,
    area: any,
    metres: (at: number[]) => number,
    count = 150,
) => {
    for (const at of placesIn(area, count)) {
        const gap = metres(at) - distance;
        expect(holds(closer, at)).toBe(!holds(farther, at));
        if (Math.abs(gap) > MARGIN) {
            expect(holds(closer, at), `${at}, ${gap} m`).toBe(gap < 0);
        }
    }
    const share = (size(closer) + size(farther)) / size(area);
    expect(share).toBeCloseTo(1, 5);
};

const question = (
    at: { lat: number; lng: number },
    adminLevel: number,
    hiderCloser = true,
) =>
    questionSchema.parse({
        id: "measuring",
        key: 1,
        data: {
            ...at,
            type: "admin-measure",
            cat: { adminLevel },
            hiderCloser,
        },
    }) as any;

const LEVELS = [2, 6, 8, 9];
const country = async () => (await luxembourgZoneById(2171347)) as any;

afterEach(() => {
    vi.unstubAllGlobals();
});
beforeEach(() => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 504 }));
});

describe("distance to the borders of Luxembourg", () => {
    it("splits the whole country right, whatever the distance", async () => {
        const area = await country();
        for (const level of LEVELS) {
            const division = await luxembourgDivision(level);
            const lines = await luxembourgBorders(level);
            const metres = distanceTo(lines.geometry.coordinates);
            for (const distance of [20, 100, 450, 800, 2300, 5000]) {
                const split = await splitAtBorders(
                    division as any,
                    distance,
                    turf.featureCollection([area]),
                );
                expectRight(split!, distance, area, metres);
            }
        }
    }, 120_000);

    it("splits an area across the border of the country right", async () => {
        const area = turf.bboxPolygon([5.6, 49.4, 6.3, 49.7]);
        for (const level of LEVELS) {
            const division = await luxembourgDivision(level);
            const lines = await luxembourgBorders(level);
            const metres = distanceTo(lines.geometry.coordinates);
            for (const distance of [60, 900, 4000]) {
                const split = await splitAtBorders(
                    division as any,
                    distance,
                    turf.featureCollection([area]),
                );
                expectRight(split!, distance, area, metres);
            }
        }
    }, 120_000);

    it("puts the seekers on the line, and stays quick", async () => {
        const area = await country();
        const mapData = turf.featureCollection([area]) as any;
        const start = performance.now();
        for (const level of [2, 6, 8]) {
            const lines = await luxembourgBorders(level);
            const metres = distanceTo(lines.geometry.coordinates);
            for (const at of [
                { lat: 49.6045, lng: 6.0905 },
                { lat: 49.98, lng: 6.02 },
                { lat: 49.75, lng: 6.2 },
            ]) {
                const [closer, farther] = await possibleAnswers(
                    question(at, level),
                    mapData,
                );
                const distance = metres([at.lng, at.lat]);
                expectRight(
                    { closer: closer.area, farther: farther.area },
                    distance,
                    area,
                    metres,
                    60,
                );
                const away = distanceTo(
                    (closer.area as any).geometry.coordinates.flat(),
                )([at.lng, at.lat]);
                expect(away).toBeLessThan(MARGIN);
                // The exact buffer had over 60 000 corners
                expect(
                    turf.coordAll(farther.area ?? turf.point([0, 0])).length,
                ).toBeLessThan(30_000);
            }
        }
        // About a second; all border lines at once took over a minute
        expect(performance.now() - start).toBeLessThan(20_000);
    }, 120_000);

    it("measures to thousands of lines as exactly as to a few", async () => {
        const lines = await luxembourgBorders(8);
        const metres = distanceTo(lines.geometry.coordinates);
        for (const at of [...placesIn(await country(), 20), [6.9, 49.2]]) {
            const found = await arcDistance(turf.point(at), lines, "meters");
            expect(Math.abs(found! - metres(at))).toBeLessThan(5);
        }
    });

    it("combines and masks such areas right", async () => {
        const area = await country();
        const mapData = turf.featureCollection([area]) as any;
        const [a, b] = await Promise.all(
            [
                question({ lat: 49.98, lng: 6.02 }, 8, false),
                question({ lat: 49.75, lng: 6.2 }, 6, false),
            ].map((x) => computeQuestionArea(x, mapData)),
        );
        const both = combineAreas(mapData, [a, b]);
        const mask = maskOf(both!);
        for (const at of placesIn(area, 400)) {
            const open = holds(a, at) && holds(b, at);
            expect(holds(both, at)).toBe(open);
            expect(holds(mask, at)).toBe(!open);
        }
        expect(size(overlapOf(a!, b!)) / size(both)).toBeCloseTo(1, 6);
        expect(combineAreas(mapData, [a])).toBe(a);
    });
});

describe("distance to a border elsewhere", () => {
    const pin = { lat: 47.6, lng: 9.3 };
    const zone = [
        [9.0, 47.4],
        [9.6, 47.45],
        [9.7, 47.8],
        [9.35, 47.65],
        [9.05, 47.85],
        [9.0, 47.4],
    ];

    it("counts from the zone of the map server, inside and out", async () => {
        let requests = 0;
        vi.stubGlobal("fetch", async () => {
            requests++;
            return new Response(
                JSON.stringify({
                    elements: [
                        {
                            type: "relation",
                            id: 1,
                            tags: { type: "boundary", name: "Zone" },
                            members: [
                                {
                                    type: "way",
                                    ref: 1,
                                    role: "outer",
                                    geometry: zone.map(([lon, lat]) => ({
                                        lon,
                                        lat,
                                    })),
                                },
                            ],
                        },
                    ],
                }),
            );
        });
        const area = turf.bboxPolygon([8.7, 47.2, 9.9, 48]);
        const [closer, farther] = await possibleAnswers(
            question(pin, 4),
            turf.featureCollection([area]) as any,
        );
        expect(requests).toBe(1);
        const metres = distanceTo([zone]);
        // Straight lines of 50 km differ a little by the kind of map
        const distance = metres([pin.lng, pin.lat]);
        for (const at of placesIn(area, 400)) {
            const gap = metres(at) - distance;
            expect(holds(closer.area, at)).toBe(!holds(farther.area, at));
            if (Math.abs(gap) > 60) {
                expect(holds(closer.area, at)).toBe(gap < 0);
            }
        }
    });

    it("leaves areas too large for a flat map to the general way", async () => {
        const area = turf.bboxPolygon([-10, 36, 30, 60]);
        const far = turf.polygon([zone]);
        expect(
            await splitAtBorders(
                { zones: [far], outline: far },
                1000,
                turf.featureCollection([area]),
            ),
        ).toBeNull();
    });
});

describe("shrinking on a flat map", () => {
    const square = (from: number, to: number) => [
        [from, from],
        [to, from],
        [to, to],
        [from, to],
        [from, from],
    ];
    const total = (rings: number[][][]) =>
        rings.reduce((sum, ring) => sum + signedArea(ring), 0);

    it("keeps what is farther than the distance from every edge", () => {
        expect(total(shrinkRings([square(0, 1000)], 100, 0.5)!)).toBeCloseTo(
            800 * 800,
            0,
        );
        expect(shrinkRings([square(0, 1000)], 501, 0.5)).toEqual([]);
        // A hole grows, with round corners
        const hole = [...square(400, 600)].reverse();
        const left = total(shrinkRings([square(0, 1000), hole], 100, 0.5)!);
        const grown = 200 * 200 + 4 * 200 * 100 + Math.PI * 100 * 100;
        expect(Math.abs(left - (800 * 800 - grown))).toBeLessThan(400);
    });
});

describe("work shared by the map and the previews", () => {
    it("is done once and stops when nobody waits any more", async () => {
        const memo = createSharedMemo<number>();
        const owner = {};
        const [a, b] = [new AbortController(), new AbortController()];
        const seen: AbortSignal[] = [];
        let finish: (value: number) => void = () => {};
        const compute = (signal: AbortSignal) => {
            seen.push(signal);
            return new Promise<number>((resolve) => (finish = resolve));
        };
        const first = memo(owner, "x", compute, a.signal);
        const second = memo(owner, "x", compute, b.signal);
        a.abort();
        await expect(first).rejects.toThrow("aborted");
        expect(seen[0].aborted).toBe(false);
        finish(3);
        expect(await second).toBe(3);
        expect(seen).toHaveLength(1);

        const c = new AbortController();
        const third = memo(owner, "y", compute, c.signal);
        c.abort();
        await expect(third).rejects.toThrow("aborted");
        await Promise.resolve();
        expect(seen[1].aborted).toBe(true);
    });
});
