import * as turf from "@turf/turf";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { polyGeoJSON } from "@/lib/context";
import type { HiderState } from "@/lib/hider";
import { INITIAL_HIDER } from "@/lib/hider";
import { affectsArea, currentAnswerId, possibleAnswers } from "@/maps/answers";
import { computeQuestionArea, type MapArea } from "@/maps/engine";
import { determineHiderAnswer } from "@/maps/hiderAnswer";
import { type Question, questionSchema } from "@/maps/schema";

const BOX = [8.1, 50.0, 8.4, 50.15] as const;
const CENTER = { lat: 50.07691750250872, lng: 8.236827850341799 };

const mapData = turf.featureCollection([turf.bboxPolygon([...BOX])]) as MapArea;

const PLACES = [
    [8.2442, 50.0819, "Museum Wiesbaden"],
    [8.2395, 50.0745, "Frauen Museum"],
    [8.2301, 50.0801, "Aktives Museum"],
    [8.2489, 50.0702, "Frauen Museum"],
] as const;

const elements = PLACES.map(([lon, lat, name], id) => ({
    type: "node",
    id: id + 1,
    lat,
    lon,
    tags: { name, iata: `A${id}`, railway: "station" },
}));

beforeAll(() => {
    polyGeoJSON.set(mapData);
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url: any) => {
            if (String(url).includes("coastline")) {
                return new Response(
                    JSON.stringify(
                        turf.featureCollection([
                            turf.lineString([
                                [7, 49],
                                [8.15, 49],
                                [8.15, 51],
                                [7, 51],
                                [7, 49],
                            ]),
                        ]),
                    ),
                );
            }
            const query = decodeURIComponent(String(url));
            if (query.includes("is_in") || query.includes("admin_level")) {
                return new Response(
                    JSON.stringify({
                        elements: [
                            {
                                type: "way",
                                id: 9,
                                tags: {
                                    name: "Mitte",
                                    "name:en": "Mitte",
                                    area: "yes",
                                    boundary: "administrative",
                                },
                                geometry: [
                                    [8.2, 50.05],
                                    [8.28, 50.05],
                                    [8.28, 50.11],
                                    [8.2, 50.11],
                                    [8.2, 50.05],
                                ].map(([lon, lat]) => ({ lat, lon })),
                                nodes: [1, 2, 3, 4, 1],
                            },
                        ],
                    }),
                );
            }
            return new Response(JSON.stringify({ elements }));
        }),
    );
});

/** A repeatable stream of points inside the map. */
const randomPoints = (count: number, seed = 1) => {
    let state = seed;
    const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
    return Array.from({ length: count }, () => ({
        lng: BOX[0] + next() * (BOX[2] - BOX[0]),
        lat: BOX[1] + next() * (BOX[3] - BOX[1]),
    }));
};

const ask = (id: string, data: Record<string, unknown>) =>
    questionSchema.parse({ id, data: { ...CENTER, ...data } });

const inside = (point: { lat: number; lng: number }, area: any) =>
    area !== null && turf.booleanPointInPolygon([point.lng, point.lat], area);

const hiderAt = (point: { lat: number; lng: number }): HiderState => ({
    ...INITIAL_HIDER,
    endgame: "off",
    station: { id: "node/99", name: "Test", ...point },
});

const geo = turf.featureCollection([turf.bboxPolygon([8.2, 50.05, 8.3, 50.1])]);
const customPoints = turf.featureCollection([
    turf.point([8.2, 50.05]),
    turf.point([8.3, 50.1]),
    turf.point([8.35, 50.02]),
]);
const a = [8.22, 50.06];
const b = [8.3, 50.1];

const CASES: [string, () => Question][] = [
    ["radius", () => ask("radius", { radius: 3, unit: "kilometers" })],
    [
        "thermometer",
        () =>
            ask("thermometer", {
                latA: a[1],
                lngA: a[0],
                latB: b[1],
                lngB: b[0],
            }),
    ],
    [
        "tentacles",
        () =>
            ask("tentacles", {
                locationType: "museum",
                radius: 2,
                unit: "kilometers",
            }),
    ],
    ["matching airport", () => ask("matching", { type: "airport" })],
    ["matching major-city", () => ask("matching", { type: "major-city" })],
    ["matching museum-full", () => ask("matching", { type: "museum-full" })],
    ["matching zone", () => ask("matching", { type: "zone" })],
    [
        "matching custom-zone",
        () => ask("matching", { type: "custom-zone", geo }),
    ],
    [
        "matching custom-points",
        () => ask("matching", { type: "custom-points", geo: customPoints }),
    ],
    ["measuring airport", () => ask("measuring", { type: "airport" })],
    ["measuring city", () => ask("measuring", { type: "city" })],
    ["measuring park-full", () => ask("measuring", { type: "park-full" })],
    ["measuring admin", () => ask("measuring", { type: "admin-measure" })],
    ["measuring coastline", () => ask("measuring", { type: "coastline" })],
    [
        "measuring custom",
        () => ask("measuring", { type: "custom-measure", geo: customPoints }),
    ],
];

describe.each(CASES)("answers: %s", (_, make) => {
    it("covers the map, matches the engine and the hider", async () => {
        const question = make();
        const answers = await possibleAnswers(question, mapData);
        expect(answers.length).toBeGreaterThanOrEqual(2);

        for (const answer of answers) {
            const picked = questionSchema.parse({
                ...question,
                data: { ...question.data, ...answer.patch },
            });
            expect(currentAnswerId(picked)).toBe(answer.id);
            expect(await computeQuestionArea(picked, mapData)).toEqual(
                answer.area,
            );
        }

        for (const point of randomPoints(40)) {
            const containing = answers.filter((x) => inside(point, x.area));
            const hider = await determineHiderAnswer(
                question,
                hiderAt(point),
                0.5,
                "kilometers",
            );
            if (hider.status !== "ok") throw new Error(hider.message);
            // Points on a border can round either way.
            if (hider.closeCall) continue;
            expect(containing.map((x) => x.id)).toEqual([hider.answerId]);
            expect(hider.reason).toMatch(/\.$/);
        }
    }, 60_000);
});

describe("answers", () => {
    it("keeps the whole map for questions about hiding zones", async () => {
        const cases = [
            ["matching", "same-length-station", 3],
            ["matching", "same-first-letter-station", 2],
            ["matching", "same-train-line", 2],
            ["matching", "museum", 2],
            ["measuring", "museum", 2],
            ["measuring", "mcdonalds", 2],
            ["measuring", "seven11", 2],
            ["measuring", "rail-measure", 2],
        ] as const;
        for (const [id, type, count] of cases) {
            const question = ask(id, {
                type,
                ...(type === "same-length-station" && {
                    lengthComparison: "same",
                }),
            });
            const answers = await possibleAnswers(question, mapData);
            expect(affectsArea(question)).toBe(false);
            expect(answers).toHaveLength(count);
            for (const answer of answers) {
                expect(turf.area(answer.area!)).toBeCloseTo(
                    turf.area(mapData),
                    0,
                );
            }
        }
    });

    it("has no answer id until answered", () => {
        const question = ask("radius", { answered: false });
        expect(currentAnswerId(question)).toBeNull();
    });

    it("finds several museums in Wiesbaden", async () => {
        const question = ask("tentacles", {
            locationType: "museum",
            radius: 2,
            unit: "kilometers",
        });
        const answers = await possibleAnswers(question, mapData);
        const places = answers.slice(0, -1);
        expect(places.length).toBeGreaterThanOrEqual(2);
        expect(answers.at(-1)!.id).toBe("none");
        expect(new Set(answers.map((x) => x.color)).size).toBe(answers.length);
        expect(new Set(answers.map((x) => x.label)).size).toBe(answers.length);

        const circle = turf.circle([CENTER.lng, CENTER.lat], 2.02);
        for (const [i, answer] of places.entries()) {
            const [lng, lat] = (answer.patch.location as any).geometry
                .coordinates;
            expect(inside({ lat, lng }, answer.area)).toBe(true);
            expect(turf.booleanWithin(answer.area!, circle)).toBe(true);
            for (const other of places.slice(i + 1)) {
                const overlap = turf.intersect(
                    turf.featureCollection([answer.area!, other.area!]),
                );
                expect(overlap ? turf.area(overlap) : 0).toBeLessThan(1000);
            }
        }
    });

    it("previews 300 places quickly with distinct neighbours", async () => {
        const places = Array.from({ length: 300 }, (_, i) =>
            turf.point(
                [8.15 + (i % 20) * 0.0101, 50.02 + Math.floor(i / 20) * 0.0071],
                { name: `P${i % 250}` },
            ),
        );
        const question = ask("tentacles", {
            locationType: "custom",
            radius: 30,
            unit: "kilometers",
            places,
        });
        const start = performance.now();
        const answers = await possibleAnswers(question, mapData);
        const elapsed = performance.now() - start;
        console.log(`300 places: ${Math.round(elapsed)} ms`);

        expect(answers).toHaveLength(301);
        expect(new Set(answers.map((x) => x.label)).size).toBe(301);
        expect(answers[0].color).not.toBe(answers[1].color);
        expect(answers[0].color).not.toBe(answers[20].color);
        expect(elapsed).toBeLessThan(10_000);
    }, 60_000);
});
