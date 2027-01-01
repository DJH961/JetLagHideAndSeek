import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
    findPlacesInZone: vi.fn(),
    findAdminBoundary: vi.fn(),
    nearestToQuestion: vi.fn(),
}));

vi.mock("@/maps/api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/api")>()),
    ...api,
}));

import { CATEGORIES } from "@/components/cards/categories";
import {
    customStations,
    includeDefaultStations,
    trainStations,
    useCustomStations,
} from "@/lib/context";
import {
    checkedFor,
    checkZones,
    compareQuestions,
    withoutZoneChange,
} from "@/lib/share/compare";
import { edgeWarning, findPinZone, findReference } from "@/maps/reference";
import {
    matchingQuestionSchema,
    measuringQuestionSchema,
    questionSchema,
} from "@/maps/schema";
import { loadStations } from "@/maps/stations";

const pin = { lat: 49.6, lng: 6.13 };

const question = (id: "matching" | "measuring", data: object) =>
    questionSchema.parse({ id, data: { ...pin, ...data } });

const element = (lon: number, name: string, iata?: string) => ({
    lat: 49.6,
    lon,
    tags: { name, iata },
});

beforeEach(() => vi.resetAllMocks());

describe("findReference", () => {
    it("is null for other question types", async () => {
        const radius = questionSchema.parse({ id: "radius", data: pin });
        expect(await findReference(radius)).toBeNull();
    });

    it("finds the nearest airport", async () => {
        api.findPlacesInZone.mockResolvedValue({
            elements: [element(6.5, "Far", "FAR"), element(6.14, "Near", "N")],
        });
        const reference = await findReference(
            question("matching", { type: "airport" }),
        );
        expect(reference?.name).toBe("Near");
        expect(reference?.distance).toBeGreaterThan(600);
        expect(reference?.distance).toBeLessThan(800);
        expect(reference?.point).toEqual({ lat: 49.6, lng: 6.14 });
    });

    it("is null when nothing exists", async () => {
        api.findPlacesInZone.mockResolvedValue({ elements: [] });
        expect(
            await findReference(question("measuring", { type: "city" })),
        ).toBeNull();
    });

    it("searches the whole zone for -full types", async () => {
        api.findPlacesInZone.mockResolvedValue({
            elements: [element(6.14, "Museum")],
        });
        const reference = await findReference(
            question("measuring", { type: "museum-full" }),
        );
        expect(reference?.name).toBe("Museum");
        expect(api.findPlacesInZone.mock.calls[0][0]).toBe("[tourism=museum]");
    });

    it("names the zone the pin is in", async () => {
        api.findAdminBoundary.mockResolvedValue({
            properties: { name: "Kanton", "name:en": "Canton Luxembourg" },
        });
        expect(
            await findReference(question("matching", { type: "zone" })),
        ).toEqual({
            name: "Canton Luxembourg",
            distance: null,
            point: null,
        });
    });

    it("takes a station which is already ruled out", async () => {
        useCustomStations.set(true);
        includeDefaultStations.set(false);
        customStations.set([
            { id: "node/1", name: "Here", lat: 49.6, lng: 6.131 },
            { id: "node/2", name: "Farther", lat: 49.6, lng: 6.3 },
        ]);
        const [, left] = await loadStations();
        // Only the other one is still possible
        trainStations.set([
            turf.circle(left, 0.5, { properties: left as any }) as any,
        ]);
        try {
            for (const type of [
                "same-length-station",
                "same-first-letter-station",
            ]) {
                const asked = question("matching", { type });
                expect((await findReference(asked))?.name).toBe("Here");
                expect((await findPinZone(asked))?.name).toBe("Here");
            }
        } finally {
            trainStations.set([]);
            useCustomStations.set(false);
        }
    });

    it("uses the nearest place of station-only types", async () => {
        api.nearestToQuestion.mockResolvedValue({
            geometry: { type: "Point", coordinates: [6.14, 49.6] },
            properties: { name: "Cité Bibliothèque" },
        });
        const reference = await findReference(
            question("matching", { type: "library" }),
        );
        expect(reference?.name).toBe("Cité Bibliothèque");
    });

    it("picks from custom points", async () => {
        const reference = await findReference(
            question("matching", {
                type: "custom-points",
                geo: [
                    {
                        type: "Feature",
                        properties: { name: "Mine" },
                        geometry: {
                            type: "Point",
                            coordinates: [6.14, 49.6],
                        },
                    },
                ],
            }),
        );
        expect(reference?.name).toBe("Mine");
        expect(reference?.point).toEqual({ lat: 49.6, lng: 6.14 });
    });

    it("propagates load failures and aborts", async () => {
        api.findPlacesInZone.mockRejectedValue(new Error("offline"));
        const airport = question("matching", { type: "airport" });
        await expect(findReference(airport)).rejects.toThrow("offline");
        const controller = new AbortController();
        controller.abort();
        await expect(
            findReference(airport, { signal: controller.signal }),
        ).rejects.toThrow("aborted");
    });
});

describe("categories", () => {
    it.each([
        ["matching", matchingQuestionSchema],
        ["measuring", measuringQuestionSchema],
    ] as const)("cover every %s type once", (kind, schema) => {
        const literals = (x: any): string[] =>
            x._def.values ??
            (x._def.value !== undefined
                ? [x._def.value]
                : (x._def.options?.flatMap(literals) ??
                  literals(x._def.innerType)));
        // The regional ones are listed by their id, see `findCategory`
        const types = schema.options
            .flatMap((x: any) => literals(x.shape.type))
            .filter((x) => x !== "local");
        expect(CATEGORIES[kind].map((x) => x.value).sort()).toEqual(
            [...types].sort(),
        );
    });
});

describe("zone changes", () => {
    const point = (lng: number, name: string) => ({
        type: "Feature",
        properties: { name },
        geometry: { type: "Point", coordinates: [lng, 49.6] },
    });
    // The bisector of the two places is at 6.135
    const nearest = (lng: number, key = 1) =>
        questionSchema.parse({
            id: "matching",
            key,
            data: {
                lat: 49.6,
                lng,
                answered: false,
                type: "custom-points",
                geo: [point(6.13, "West"), point(6.14, "East")],
            },
        });

    it("measures the way to the bisector", async () => {
        const zone = (await findPinZone(nearest(6.13493)))!;
        expect(zone.name).toBe("West");
        expect(zone.neighbour).toBe("East");
        expect(zone.margin).toBeGreaterThan(4);
        expect(zone.margin).toBeLessThan(6);
        expect(edgeWarning(zone, "meters")).toBe(
            "Only 5 m from the border to East.",
        );
    });

    it("flags pins 10 m apart on both sides of it", async () => {
        const check = await checkZones(
            { mine: nearest(6.13493), theirs: nearest(6.13507, 2) },
            "meters",
        );
        expect(check).toMatchObject({
            status: "flip",
            change: "Yours: West. Theirs: East.",
        });
    });

    it("only warns on the same side, and not far from it", async () => {
        const near = await checkZones(
            { mine: nearest(6.1348), theirs: nearest(6.1347, 2) },
            "meters",
        );
        expect(near).toMatchObject({ status: "same" });
        expect((near as any).warning).toContain("border to East");
        const far = await checkZones(
            { mine: nearest(6.131), theirs: nearest(6.132, 2) },
            "meters",
        );
        expect(far).toEqual({ status: "same", warning: null, note: null });
    });

    it("flags a pin across a zone border", async () => {
        const zone = (name: string, west: number, east: number) => ({
            type: "Feature",
            properties: { name },
            geometry: {
                type: "Polygon",
                coordinates: [
                    [
                        [west, 49.5],
                        [east, 49.5],
                        [east, 49.7],
                        [west, 49.7],
                        [west, 49.5],
                    ],
                ],
            },
        });
        const pinned = (lng: number) =>
            questionSchema.parse({
                id: "matching",
                data: {
                    lat: 49.6,
                    lng,
                    type: "custom-zone",
                    geo: {
                        type: "FeatureCollection",
                        features: [zone("A", 6, 6.1), zone("B", 6.1, 6.2)],
                    },
                },
            });
        const check = await checkZones(
            { mine: pinned(6.0999), theirs: pinned(6.1001) },
            "meters",
        );
        expect(check).toMatchObject({
            status: "flip",
            change: "Yours: A. Theirs: B.",
        });
    });

    it("compares the places within a tentacle's reach", async () => {
        // The place is about 1009 m east of 6.13 at this latitude
        const tentacle = (lng: number) =>
            questionSchema.parse({
                id: "tentacles",
                data: {
                    lat: 49.6,
                    lng,
                    radius: 1000,
                    unit: "meters",
                    locationType: "custom",
                    places: [point(6.144, "Villa")],
                },
            });
        const outside = (await findPinZone(tentacle(6.13)))!;
        expect(edgeWarning(outside, "meters")).toMatch(
            /^Villa is only \d+ m outside the reach\.$/,
        );
        const check = await checkZones(
            { mine: tentacle(6.13), theirs: tentacle(6.1303) },
            "meters",
        );
        expect(check).toMatchObject({
            status: "flip",
            change: "Only theirs reaches Villa.",
        });
    });

    it("says when it could not check", async () => {
        api.findPlacesInZone.mockRejectedValue(new Error("offline"));
        const airport = question("matching", { type: "airport" });
        expect(
            await checkZones({ mine: airport, theirs: airport }, "meters"),
        ).toEqual({ status: "unchecked" });
    });

    it("leaves zone changes out when taking all pins", async () => {
        const { different } = compareQuestions(
            [nearest(6.13493, 1), nearest(6.131, 2)],
            [nearest(6.13507, 1), nearest(6.132, 2)],
        );
        const checks = Object.fromEntries(
            await Promise.all(
                different.map(async (pair) => [
                    pair.mine.key,
                    {
                        for: checkedFor(pair),
                        check: await checkZones(pair, "meters"),
                    },
                ]),
            ),
        );
        expect(
            withoutZoneChange(different, checks).map((x) => x.mine.key),
        ).toEqual([2]);
        expect(withoutZoneChange(different, {})).toEqual([]);
    });
});
