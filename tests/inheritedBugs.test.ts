/** Faults which came with the original app. */
import * as turf from "@turf/turf";
import { afterEach, describe, expect, it, vi } from "vitest";

const stores = vi.hoisted(() => {
    const kept = new Map<string, Response>();
    (globalThis as any).caches = {
        open: async () => ({
            match: async (url: string) => kept.get(url)?.clone(),
            put: async (url: string, r: Response) => void kept.set(url, r),
            delete: async (url: string) => kept.delete(url),
            keys: async () => [...kept.keys()],
        }),
    };
    return kept;
});

import { polyGeoJSON } from "@/lib/context";
import { splitPlusCode } from "@/lib/plusCode";
import { findPlacesInZone, geocode, MAJOR_CITY_FILTER } from "@/maps/api";
import { hasPin, zonesOf } from "@/maps/customZones";
import { adjustPerMatching } from "@/maps/questions/matching";

const box = (w: number, s: number, e: number, n: number) =>
    turf.bboxPolygon([w, s, e, n]);
const game = turf.featureCollection([box(6, 49, 9, 51)]);
const inside = (area: any, lng: number, lat: number) =>
    turf.booleanPointInPolygon([lng, lat], area);

afterEach(() => {
    polyGeoJSON.set(null);
    stores.clear();
    vi.unstubAllGlobals();
});

describe("several drawn zones", () => {
    // As the drawing tool stores them
    const geo = turf.combine(
        turf.featureCollection([box(6, 49, 7, 50), box(8, 50, 9, 51)]),
    ).features[0];
    const ask = (lat: number, lng: number, zones: any = geo) =>
        adjustPerMatching(
            { type: "custom-zone", lat, lng, same: true, geo: zones } as any,
            game,
        );

    it("counts only the one with the pin", async () => {
        const area = await ask(49.5, 6.5);
        expect(inside(area, 6.5, 49.5)).toBe(true);
        expect(inside(area, 8.5, 50.5)).toBe(false);
    });

    it("counts all of them with the pin outside", async () => {
        const area = await ask(49.5, 8.5);
        expect(inside(area, 6.5, 49.5)).toBe(true);
        expect(inside(area, 8.5, 50.5)).toBe(true);
    });

    it("keeps a country and its islands together", async () => {
        const country = { ...geo, properties: { name: "Land" } };
        const area = await ask(49.5, 6.5, country);
        expect(inside(area, 8.5, 50.5)).toBe(true);
        expect(zonesOf(country)).toHaveLength(1);
    });

    it("shows a pin only when it matters", () => {
        const question = (zones: any) => ({
            id: "matching",
            data: { type: "custom-zone", geo: zones },
        });
        expect(hasPin(question(geo))).toBe(true);
        expect(hasPin(question(box(6, 49, 7, 50)))).toBe(false);
        expect(hasPin(question(undefined))).toBe(false);
    });
});

describe("drawn game areas", () => {
    const search = async (area: any, elements: any[] = []) => {
        stores.clear();
        polyGeoJSON.set(area);
        const load = vi.fn<(url: string) => Promise<Response>>(
            async () => new Response(JSON.stringify({ elements })),
        );
        vi.stubGlobal("fetch", load);
        const data = await findPlacesInZone(
            "[a=b]",
            undefined,
            "nwr",
            "center",
            ["[c=d]"],
        );
        return { data, query: decodeURIComponent(load.mock.calls[0][0]) };
    };

    it("asks for each part on its own", async () => {
        const parts = [box(0, 0, 1, 1), box(5, 5, 6, 6)];
        const separate = await search(turf.featureCollection(parts));
        const joined = await search(
            turf.combine(turf.featureCollection(parts)),
        );
        for (const { query } of [separate, joined]) {
            expect(query.match(/poly:"[-\d. ]+"/g)).toHaveLength(4);
            expect(query).toContain('nwr[c=d](poly:"5 5 5 6 6 6 6 5 5 5");');
        }
    });

    it("asks for a single one as before, so prepared data still fits", async () => {
        const { query } = await search(
            turf.featureCollection([box(0, 0, 1, 1)]),
        );
        const ring = "0 0 0 1 1 1 1 0 0 0";
        expect(query.split("?data=")[1]).toBe(
            `\n[out:json];\n(\nnwr[a=b](poly:"${ring}");\nnwr[c=d](poly:"${ring}");\n);\nout center;\n`,
        );
    });

    it("leaves out places in a hole", async () => {
        const area = turf.polygon([
            box(0, 0, 9, 9).geometry.coordinates[0],
            box(4, 4, 5, 5).geometry.coordinates[0],
        ]);
        const { data } = await search(turf.featureCollection([area]), [
            { id: 1, lat: 1, lon: 1 },
            { id: 2, center: { lat: 4.5, lon: 4.5 } },
        ]);
        expect(data.elements.map((x: any) => x.id)).toEqual([1]);
    });
});

it("finds every city of a million and more", () => {
    const pattern = new RegExp(/~"(.+)"/.exec(MAJOR_CITY_FILTER)![1]);
    for (const x of ["1000000", "8336817", "10562088", "20462610"]) {
        expect(pattern.test(x)).toBe(true);
    }
    for (const x of ["999999", "0999999", "many"]) {
        expect(pattern.test(x)).toBe(false);
    }
});

describe("Plus Codes", () => {
    it("keep the whole name of the town", () => {
        expect(splitPlusCode(" PXF7+XF Jersey City, New Jersey ")).toEqual({
            code: "PXF7+XF",
            place: "Jersey City, New Jersey",
        });
        expect(splitPlusCode("87G7PXF7+XF").place).toBe("");
    });

    it("search for names with any sign", async () => {
        const load = vi.fn<(url: string) => Promise<Response>>(
            async () => new Response('{"features":[]}'),
        );
        vi.stubGlobal("fetch", load);
        await geocode("Bath & Wells #1", "en");
        expect(new URL(load.mock.calls[0][0]).searchParams.get("q")).toBe(
            "Bath & Wells #1",
        );
    });
});
