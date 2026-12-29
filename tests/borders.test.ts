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
import { areaBorders, areaDivision, areaZoneById } from "@/maps/areaZones";
import {
    combineAreas,
    combineSoftly,
    computeQuestionArea,
    maskOf,
    without,
} from "@/maps/engine";
import { arcDistance, overlapOf, splitAtBorders } from "@/maps/geo-utils";
import { planeAround } from "@/maps/geo-utils/plane";
import { shrinkRings, signedArea } from "@/maps/geo-utils/shrink";
import { createSharedMemo } from "@/maps/questions/memo";
import { questionSchema } from "@/maps/schema";

const luxembourgBorders = (level: number) => areaBorders("luxembourg", level);
const luxembourgDivision = (level: number) => areaDivision("luxembourg", level);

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
const country = async () => (await areaZoneById(2171347)) as any;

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

    it("combines them with every other kind of answer", async () => {
        const area = await country();
        const mapData = turf.featureCollection([area]) as any;
        const other = (id: string, data: object) =>
            questionSchema.parse({ id, key: 1, data }) as any;
        const radar = { lat: 49.7, lng: 6.1, radius: 10, unit: "kilometers" };
        const list = [
            question({ lat: 49.98, lng: 6.02 }, 8),
            question({ lat: 49.75, lng: 6.2 }, 8, false),
            question({ lat: 49.75, lng: 6.2 }, 6),
            question({ lat: 49.98, lng: 6.02 }, 6, false),
            question({ lat: 49.8, lng: 6.2 }, 2),
            question({ lat: 49.6116, lng: 6.1296 }, 9, false),
            other("radius", { ...radar, within: true }),
            other("radius", { ...radar, within: false }),
            other("thermometer", {
                latA: 49.6,
                lngA: 6.1,
                latB: 49.7,
                lngB: 6.2,
                warmer: true,
            }),
            other("matching", {
                lat: 49.6116,
                lng: 6.1296,
                type: "zone",
                cat: { adminLevel: 6 },
                same: true,
            }),
            other("matching", {
                lat: 49.75,
                lng: 6.2,
                type: "zone",
                cat: { adminLevel: 8 },
                same: false,
            }),
        ];
        const areas = [];
        for (const x of list) {
            areas.push((await computeQuestionArea(x, mapData))!);
        }
        const places = placesIn(area, 80);
        const inside = areas.map((x) => places.map((at) => holds(x, at)));
        for (let i = 0; i < areas.length; i++) {
            for (let j = 0; j < i; j++) {
                const both = await combineSoftly(mapData, [areas[i], areas[j]]);
                const cut = both ? await without(areas[i], both) : areas[i];
                places.forEach((at, k) => {
                    const open = inside[i][k] && inside[j][k];
                    expect(holds(both, at), `${i} and ${j}: ${at}`).toBe(open);
                    expect(holds(cut, at), `${i} less ${j}: ${at}`).toBe(
                        inside[i][k] && !open,
                    );
                });
                // The area turf gives for a long line depends on its corners
                expect(
                    (size(both) + size(cut) - size(areas[i])) / size(area),
                ).toBeCloseTo(0, 5);
            }
        }
        // Three at once, in either order
        const some = [areas[0], areas[3], areas[8]];
        const [there, back] = await Promise.all([
            combineSoftly(mapData, some),
            combineSoftly(mapData, [...some].reverse()),
        ]);
        expect(size(there)).toBeGreaterThan(0);
        expect((size(there) - size(back)) / size(area)).toBeCloseTo(0, 5);
    }, 120_000);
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

describe("what two areas with many corners share", () => {
    /** A square with many corners on its sides. */
    const square = (w: number, s: number, side: number, ...holes: any[]) => {
        const steps = 60;
        const at = (k: number) => (side * k) / steps;
        const ks = Array.from({ length: steps }, (_, k) => k);
        const ring = [
            ...ks.map((k) => [w + at(k), s]),
            ...ks.map((k) => [w + side, s + at(k)]),
            ...ks.map((k) => [w + side - at(k), s + side]),
            ...ks.map((k) => [w, s + side - at(k)]),
            [w, s],
        ];
        return turf.polygon([
            ring,
            ...holes.map((x) => [...x.geometry.coordinates[0]].reverse()),
        ]);
    };
    const same = (a: any, b: any) => {
        const right = turf.intersect(turf.featureCollection([a, b]));
        const found = overlapOf(a, b);
        const slack = 1e-6 * Math.max(size(a), size(b));
        expect(Math.abs(size(found) - size(right))).toBeLessThan(slack);
        expect(Math.abs(size(overlapOf(b, a)) - size(right))).toBeLessThan(
            slack,
        );
        if (found && right) {
            const off = turf.difference(turf.featureCollection([found, right]));
            expect(size(off)).toBeLessThan(slack);
        }
    };
    const big = (...holes: any[]) => square(6, 49, 1, ...holes);

    it("is right for holes in all positions", () => {
        const hole = square(6.3, 49.3, 0.3);
        // Two sides of a frame, which leave something between them
        const left = square(6.25, 49.25, 0.4, square(6.3, 49.3, 0.3));
        const cases: [any, any][] = [
            [big(), big()],
            [big(hole), big()],
            [big(hole), big(hole)],
            [big(hole), hole],
            [big(hole), square(6.4, 49.4, 0.1)],
            [big(hole), square(6.2, 49.2, 0.6)],
            [big(hole), big(square(6.4, 49.4, 0.1))],
            [big(hole), big(square(6.5, 49.5, 0.3))],
            [big(hole), big(square(6.6, 49.3, 0.3))],
            [big(hole), square(6.5, 49.5, 0.3)],
            [big(hole), square(6.8, 49.8, 0.6)],
            [big(hole), square(7.5, 49, 0.5)],
            [big(hole), square(7, 49, 0.5)],
            [big(hole), square(6.5, 49, 0.5)],
            [big(hole), left],
            [big(square(6.05, 49.05, 0.2), hole), square(5.9, 48.9, 0.5)],
            [
                big(square(6.1, 49.1, 0.3), square(6.5, 49.5, 0.3)),
                big(square(6.35, 49.2, 0.35), square(6.2, 49.35, 0.35)),
            ],
        ];
        for (const [a, b] of cases) same(a, b);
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
