import { readFile } from "node:fs/promises";
import { join } from "node:path";

import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { mapGeoJSON, polyGeoJSON } from "@/lib/context";
import { readTopology } from "@/maps/heavy/land";
import { decodeHeight, heightBand, pictures } from "@/maps/heights";
import { landmassAround, landmassName } from "@/maps/landmass";
import { natureBoundary, natureName, type NatureType } from "@/maps/nature";
import {
    covers,
    nearestRegion,
    nearestShape,
    type Shape,
} from "@/maps/nearestShape";

const square = (
    name: string,
    w: number,
    s: number,
    e: number,
    n: number,
): Shape => ({
    name,
    polygons: [turf.bboxPolygon([w, s, e, n]).geometry.coordinates],
});

/** Every place of a raster must be on the side of its own nearest shape. */
const agrees = async (
    area: any,
    box: number[],
    same: (at: { lat: number; lng: number }) => boolean | null,
) => {
    let [right, all] = [0, 0];
    const [w, s, e, n] = box;
    for (let i = 1; i < 25; i++) {
        for (let j = 1; j < 25; j++) {
            const at = {
                lng: w + ((e - w) * i) / 25,
                lat: s + ((n - s) * j) / 25,
            };
            const expected = same(at);
            if (expected === null) continue;
            all++;
            const inside = turf.booleanPointInPolygon([at.lng, at.lat], area);
            if (inside === expected) right++;
        }
    }
    return right / all;
};

describe("the nearest shape", () => {
    const shapes = [
        square("A", 0, 0, 1, 3),
        square("B", 1, 0, 2, 3),
        square("C", 2, 0, 3, 3),
    ];
    const box = [0, 0, 3, 3] as [number, number, number, number];

    it("is the one around a place, or the nearest other one", () => {
        const at = { lat: 1, lng: 1.2 };
        expect(nearestShape(shapes, at)!.shape.name).toBe("B");
        expect(nearestShape(shapes, at, true)!.shape.name).toBe("A");
        expect(covers(shapes[0], at)).toBe(false);
    });

    it("leaves out the own country everywhere", () => {
        const area = nearestRegion(
            shapes,
            box,
            { lat: 1, lng: 1.2 },
            {
                foreign: true,
            },
        )!;
        const kept = (lng: number) =>
            turf.booleanPointInPolygon([lng, 1.5], area);
        // In A the nearest foreign one is B, in the west of B it is A
        expect([0.5, 1.1, 1.4, 1.6, 2.5].map(kept)).toEqual([
            false,
            true,
            true,
            false,
            false,
        ]);
    });
});

const LUX: [number, number, number, number] = [5.75, 49.45, 6.5, 50.18];

beforeEach(() => {
    polyGeoJSON.set(null);
    mapGeoJSON.set(turf.featureCollection([turf.bboxPolygon(LUX)]) as any);
    vi.stubGlobal("fetch", async (url: string) => {
        const file = /(countries10|seas)\.json/.exec(url)?.[0];
        if (file) {
            return new Response(
                await readFile(join(__dirname, "../public", file)),
            );
        }
        if (url.includes("arcgis")) {
            return Response.json({
                features: [
                    turf.bboxPolygon([5, 49, 6.1, 51], {
                        properties: { ECO_NAME: "West" },
                    }),
                    turf.bboxPolygon([6.1, 49, 7, 51], {
                        properties: { ECO_NAME: "East" },
                    }),
                ],
            });
        }
        return new Response("tile");
    });
    // Higher towards the east of each tile
    pictures.read = async () => {
        const data = new Uint8ClampedArray(256 * 256 * 4);
        for (let i = 0; i < 256 * 256; i++) {
            const height = 32768 + 200 + (i % 256);
            data[i * 4] = height >> 8;
            data[i * 4 + 1] = height & 255;
        }
        return data;
    };
});

describe("with the real data", () => {
    const city = { lat: 49.61, lng: 6.13 };
    const real = async () => {
        const topology = JSON.parse(
            await readFile(
                join(__dirname, "../public/countries10.json"),
                "utf-8",
            ),
        );
        const polygons = readTopology(topology);
        return topology.objects.countries.geometries.map((x: any) => ({
            name: x.properties.name,
            polygons: polygons(x),
        })) as Shape[];
    };

    it("knows the names", async () => {
        const name = (type: NatureType, at = city) => natureName(type, at);
        expect(await name("foreign-country")).toBe("France");
        expect(await name("foreign-country", { lat: 50.05, lng: 5.9 })).toBe(
            "Belgium",
        );
        expect(await name("sea")).toBe("North Sea");
        expect(await name("sea", { lat: 43.7, lng: 11.2 })).toBe(
            // By the IHO the Ligurian Sea ends north of Pisa
            "Tyrrhenian Sea",
        );
        expect(await name("sea", { lat: 44.4, lng: 8.95 })).toBe(
            "Ligurian Sea",
        );
        expect(await name("sea", { lat: 41.9, lng: 12.5 })).toBe(
            "Tyrrhenian Sea",
        );
        expect(await landmassName(city)).toMatch(/^Land of [\d,]{9,} km²$/);
        expect(await name("ecoregion")).toBe("East");
        expect(await name("ecoregion", { lat: 49.7, lng: 5.95 })).toBe("West");
    });

    it("draws where the nearest foreign country is the same", async () => {
        const shapes = await real();
        const area = await natureBoundary("foreign-country", city);
        const near = shapes.filter((s) =>
            ["France", "Germany", "Belgium", "Luxembourg"].includes(s.name),
        );
        const share = await agrees(area, LUX, (at) => {
            const found = nearestShape(near, at, true)!;
            return found.shape.name === "France";
        });
        expect(share).toBeGreaterThan(0.985);
    }, 60_000);

    it("keeps the whole area when all of it is one land", async () => {
        const area = await landmassAround(city);
        expect(await agrees(area, LUX, () => true)).toBe(1);
        const sea = await natureBoundary("sea", city);
        expect(await agrees(sea, LUX, () => true)).toBeGreaterThan(0.95);
    });

    it("tells an island from the mainland", async () => {
        const box = [14.5, 37, 17, 39] as [number, number, number, number];
        mapGeoJSON.set(turf.featureCollection([turf.bboxPolygon(box)]) as any);
        const catania = { lat: 37.5, lng: 15.05 };
        const area = await landmassAround(catania);
        const on = (lng: number, lat: number) =>
            turf.booleanPointInPolygon([lng, lat], area as any);
        expect(on(14.8, 37.3)).toBe(true);
        expect(on(16.3, 38.6)).toBe(false);
    });
});

describe("heights", () => {
    it("reads them from the colours of the map", () => {
        expect(decodeHeight(128, 0, 0)).toBe(0);
        expect(decodeHeight(129, 44, 128)).toBe(300.5);
    });

    it("counts 30% up and down as the same, at least 5 m", () => {
        expect(heightBand(300)).toEqual([210, 390]);
        expect(heightBand(-2)).toEqual([-7, 3]);
        expect(heightBand(0)).toEqual([-5, 5]);
    });

    it("draws the band", async () => {
        const at = { lat: 49.8, lng: 6.1 };
        const text = (await natureName("elevation", at))!;
        const [own, low, high] = text.match(/\d+/g)!.map(Number);
        expect(low).toBeCloseTo(own * 0.7, -1);
        expect(high).toBeCloseTo(own * 1.3, -1);
        const area = await natureBoundary("elevation", at);
        let checked = 0;
        for (let i = 0; i < 40; i++) {
            const spot = { lat: 49.7, lng: 5.8 + (i * 0.65) / 40 };
            const height = Number(
                /^-?\d+/.exec((await natureName("elevation", spot))!)![0],
            );
            // Right at the edge a metre more or less is rounding
            if (Math.min(Math.abs(height - low), Math.abs(height - high)) < 3) {
                continue;
            }
            checked++;
            expect(
                turf.booleanPointInPolygon([spot.lng, spot.lat], area as any),
            ).toBe(height > low && height < high);
        }
        expect(checked).toBeGreaterThan(20);
    });
});

it("does not keep an error which looks like an answer", async () => {
    vi.resetModules();
    const fresh = await import("@/maps/nature");
    const context = await import("@/lib/context");
    context.mapGeoJSON.set(
        turf.featureCollection([turf.bboxPolygon(LUX)]) as any,
    );
    vi.stubGlobal("fetch", async () => Response.json({ error: { code: 400 } }));
    await expect(
        fresh.natureBoundary("ecoregion", { lat: 49.6, lng: 6.1 }),
    ).rejects.toThrow("not available");
});
