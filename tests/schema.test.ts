import * as turf from "@turf/turf";
import { describe, expect, it } from "vitest";

import { defaultUnit } from "@/lib/context";
import { edition } from "@/lib/edition";
import { tentacleDistanceNow as tentacleDistance } from "@/lib/game/rules";
import { computeQuestionArea, type MapArea } from "@/maps/engine";
import { questionSchema, questionsSchema } from "@/maps/schema";

const at = { lat: 50, lng: 8 };
const parse = (id: string, data: Record<string, unknown>) =>
    questionSchema.parse({ id, data: { ...at, ...data } }).data as any;

describe("schema", () => {
    it("loads old saved questions as answered and keeps place ids", () => {
        const [radius, tentacle, thermometer] = questionsSchema.parse(
            JSON.parse(
                JSON.stringify([
                    { id: "radius", key: 1, data: { ...at, radius: 5 } },
                    {
                        id: "tentacles",
                        key: 2,
                        data: {
                            ...at,
                            radius: 15,
                            unit: "miles",
                            locationType: "zoo",
                            location: {
                                type: "Feature",
                                geometry: {
                                    type: "Point",
                                    coordinates: [8, 50],
                                },
                                properties: { name: "Zoo", id: "node/5" },
                            },
                        },
                    },
                    {
                        id: "thermometer",
                        key: 3,
                        data: { latA: 1, lngA: 1, latB: 2, lngB: 2 },
                    },
                ]),
            ),
        ) as any[];
        expect(radius.data.answered).toBe(true);
        expect(thermometer.data.answered).toBe(true);
        expect(tentacle.data.location.properties.id).toBe("node/5");
    });

    it("replaces a null or NaN radius", () => {
        expect(parse("radius", { radius: null }).radius).toBe(50);
        expect(parse("radius", { radius: NaN }).radius).toBe(50);
        expect(
            parse("tentacles", { radius: null, unit: "meters" }).radius,
        ).toBeGreaterThan(1000);
    });

    it("uses the edition's tentacle distances", () => {
        expect(tentacleDistance("metric", "library").value).toBe(2);
        expect(tentacleDistance("metric", "aquarium").value).toBe(25);
        expect(tentacleDistance("imperial", "custom").value).toBe(15);

        edition.set("metric");
        for (const [locationType, radius] of [
            ["museum", 2],
            ["zoo", 25],
        ] as const) {
            expect(parse("tentacles", { locationType })).toMatchObject({
                radius,
                unit: "kilometers",
            });
        }
        expect(parse("radius", {}).unit).toBe("kilometers");

        edition.set(null);
        defaultUnit.set("miles");
        expect(parse("tentacles", { locationType: "museum" })).toMatchObject({
            radius: 1,
            unit: "miles",
        });
        expect(parse("tentacles", {}).radius).toBe(15);
    });

    it("removes nothing while unanswered", async () => {
        const mapData = turf.featureCollection([
            turf.bboxPolygon([7.9, 49.9, 8.1, 50.1]),
        ]) as MapArea;
        for (const question of [
            questionSchema.parse({
                id: "radius",
                data: { ...at, radius: 1, answered: false },
            }),
            questionSchema.parse({
                id: "tentacles",
                data: { ...at, locationType: "museum", answered: false },
            }),
        ]) {
            const area = await computeQuestionArea(question, mapData);
            expect(turf.area(area!)).toBeCloseTo(turf.area(mapData), 0);
        }
    });
});
