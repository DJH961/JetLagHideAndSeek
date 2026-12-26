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
import { findReference } from "@/maps/reference";
import {
    matchingQuestionSchema,
    measuringQuestionSchema,
    questionSchema,
} from "@/maps/schema";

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
        const types = schema.options.flatMap((x: any) =>
            literals(x.shape.type),
        );
        expect(CATEGORIES[kind].map((x) => x.value).sort()).toEqual(
            [...types].sort(),
        );
    });
});
