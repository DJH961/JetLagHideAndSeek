import * as turf from "@turf/turf";
import { describe, expect, it, vi } from "vitest";

import { OverpassError } from "@/maps/api";
import { combineAreas, computeQuestionArea, type MapArea } from "@/maps/engine";
import { questionSchema } from "@/maps/schema";

const zone = () =>
    turf.featureCollection([turf.bboxPolygon([6, 49.5, 6.3, 49.7])]) as MapArea;

const radius = (lng: number, within = true) =>
    questionSchema.parse({
        id: "radius",
        data: { lat: 49.6, lng, radius: 3, unit: "miles", within },
    });

describe("engine", () => {
    it("reuses areas until relevant data changes", async () => {
        const mapData = zone();
        const question = radius(6.1);
        const first = await computeQuestionArea(question, mapData);
        question.data.collapsed = true;
        (question.data as any).color = "red";
        expect(await computeQuestionArea(question, mapData)).toBe(first);
        (question.data as any).radius = 4;
        expect(await computeQuestionArea(question, mapData)).not.toBe(first);
    });

    it("combines areas and reports emptiness as null", async () => {
        const mapData = zone();
        const west = await computeQuestionArea(radius(6.05), mapData);
        const east = await computeQuestionArea(radius(6.25), mapData);
        expect(combineAreas(mapData, [west])).not.toBeNull();
        expect(combineAreas(mapData, [west, east])).toBeNull();
        expect(combineAreas(mapData, [west, null])).toBeNull();
        expect(turf.area(combineAreas(mapData, [])!)).toBeCloseTo(
            turf.area(mapData),
            0,
        );
    });

    it("rejects when aborted", async () => {
        const controller = new AbortController();
        controller.abort();
        await expect(
            computeQuestionArea(radius(6.1), zone(), controller.signal),
        ).rejects.toThrow("aborted");
    });

    it("propagates load failures and does not cache them", async () => {
        const mapData = zone();
        const question = questionSchema.parse({
            id: "tentacles",
            data: {
                lat: 49.6,
                lng: 6.13,
                radius: 3,
                unit: "miles",
                locationType: "museum",
                location: {
                    type: "Feature",
                    geometry: { type: "Point", coordinates: [6.12, 49.6] },
                    properties: { name: "A" },
                },
            },
        });
        const fetchMock = vi.fn(async (): Promise<Response> => {
            throw new TypeError("offline");
        });
        vi.stubGlobal("fetch", fetchMock);
        await expect(computeQuestionArea(question, mapData)).rejects.toThrow(
            OverpassError,
        );

        fetchMock.mockImplementation(
            async () =>
                new Response(
                    JSON.stringify({
                        elements: [6.12, 6.15].map((lon, i) => ({
                            type: "node",
                            id: i,
                            lat: 49.6,
                            lon,
                            tags: { name: i ? "B" : "A" },
                        })),
                    }),
                ),
        );
        const area = await computeQuestionArea(question, mapData);
        expect(turf.booleanPointInPolygon([6.11, 49.6], area!)).toBe(true);
        expect(turf.booleanPointInPolygon([6.16, 49.6], area!)).toBe(false);
    });
});
