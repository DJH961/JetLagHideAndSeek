import { readFileSync } from "node:fs";

import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getOverpassData, findPlacesInZone, cacheFetch } = vi.hoisted(() => ({
    cacheFetch: vi.fn(),
    getOverpassData: vi.fn(),
    findPlacesInZone: vi.fn(),
}));
vi.mock("@/maps/api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/api")>()),
    getOverpassData,
    findPlacesInZone,
    cacheFetch,
}));

import { kindsOf } from "@/components/hider/useStationList";
import {
    isTypeOn as isTypeOnIn,
    listedTags,
    packById,
    readyArea,
    readyPackOf,
    readyStations,
    readyTypes,
    switchType as switchTypeIn,
    typeCount as typeCountIn,
} from "@/lib/areas";
import {
    customStations,
    disabledStations,
    includeDefaultStations,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import { areaText } from "@/lib/game/setupChange";
import { readyAreaStations, stationsForArea } from "@/lib/readyArea";
import {
    applyGameArea,
    applyStations,
    parseGameArea,
    readGameArea,
} from "@/lib/share/mapState";
import { linesAt, loadLines } from "@/maps/lines";
import { loadAllStations, loadStations } from "@/maps/stations";

const lake = packById("lake-constance")!;
const lakeConstanceArea = () => readyArea(lake);
const lakeConstanceStations = () => readyStations(lake);
const isLakeConstance = (area: Parameters<typeof readyPackOf>[0]) =>
    readyPackOf(area) === lake;
const LAKE_TYPES = readyTypes(lake);
const isTypeOn = (type: string, off: string[]) => isTypeOnIn(lake, type, off);
const typeCount = (type: string, off: string[]) => typeCountIn(lake, type, off);
const switchType = (type: string, on: boolean, off: string[]) =>
    switchTypeIn(lake, type, on, off);

const go = (to: ReturnType<typeof lakeConstanceArea> | null) => {
    const stations = stationsForArea(polyGeoJSON.get(), to);
    polyGeoJSON.set(to as any);
    if (stations) applyStations(stations);
};

beforeEach(() => {
    getOverpassData.mockReset();
    findPlacesInZone.mockReset();
    polyGeoJSON.set(null);
    readyAreaStations.set({});
    useCustomStations.set(false);
    includeDefaultStations.set(false);
    customStations.set([]);
    disabledStations.set([]);
});

describe("Lake Constance", () => {
    it("has one closed outline around all its stations", () => {
        const [area] = lakeConstanceArea().features as any[];
        expect(area.geometry.coordinates).toHaveLength(1);
        const ring = area.geometry.coordinates[0];
        expect(ring.at(-1)).toEqual(ring[0]);
        expect(turf.kinks(area).features).toEqual([]);
        const { customStations: all } = lakeConstanceStations();
        expect(new Set(all.map((x) => x.id)).size).toBe(all.length);
        const edge = turf.polygonToLine(area) as any;
        for (const { name, lng, lat } of all) {
            // A zone of 1 km fits as well
            expect([
                name,
                turf.booleanPointInPolygon([lng, lat], area),
                turf.pointToLineDistance([lng, lat], edge) > 1,
            ]).toEqual([name, true, true]);
        }
    });

    it("loads its stations without a map server, few-day ones left out", async () => {
        go(lakeConstanceArea());
        const all = await loadAllStations();
        const names = (await loadStations()).map((x) => x.properties.name);
        expect(all).toHaveLength(238);
        expect(names).toHaveLength(232);
        expect(names).toContain("Meersburg (ferry)");
        expect(names).not.toContain("Bad Wurzach");
        expect(findPlacesInZone).not.toHaveBeenCalled();
        expect(getOverpassData).not.toHaveBeenCalled();
    });

    it("has its own lines, those with one number told apart", async () => {
        cacheFetch.mockImplementation(async (url: string) => {
            expect(url).toMatch(/areas\/lake-constance\/lines\.json/);
            return new Response(
                readFileSync("public/areas/lake-constance/lines.json"),
            );
        });
        go(lakeConstanceArea());
        const all = await loadAllStations();
        const lines = await loadLines(all);
        expect(getOverpassData).not.toHaveBeenCalled();
        const at = (name: string) =>
            linesAt(lines, all.find((x) => x.properties.name === name)!).map(
                (x) => x.ref,
            );
        expect(at("Bregenz")).toContain("S1 (Vorarlberg)");
        expect(at("St. Gallen")).toContain("S1 (Ostwind)");
        expect(at("St. Gallen")).not.toContain("S1 (Vorarlberg)");
        expect(at("Konstanz").length).toBeGreaterThan(2);
        const served = all.filter((x) => linesAt(lines, x).length > 0);
        expect(served.length).toBeGreaterThan(all.length * 0.8);
    });

    it("gives back the former stations, and keeps edits for the next time", () => {
        disabledStations.set(["node/1"]);
        go(lakeConstanceArea());
        const own = { id: "added-1", name: "Mainau", lat: 47.7, lng: 9.2 };
        customStations.set([...customStations.get(), own]);

        go(null);
        expect(useCustomStations.get()).toBe(false);
        expect(customStations.get()).toEqual([]);
        expect(disabledStations.get()).toEqual(["node/1"]);

        go(lakeConstanceArea());
        expect(customStations.get()).toHaveLength(239);
        expect(customStations.get()).toContainEqual(own);
    });

    it("leaves the stations alone between other areas", () => {
        const other = { features: [{ properties: {} }] };
        expect(stationsForArea(null, other)).toBeNull();
        expect(
            stationsForArea(lakeConstanceArea(), lakeConstanceArea()),
        ).toBeNull();
    });

    it("keeps its name on other phones", () => {
        const before = readGameArea();
        const received = parseGameArea(
            JSON.parse(
                JSON.stringify({
                    location: null,
                    additionalLocations: [],
                    polygon: lakeConstanceArea(),
                }),
            ),
        );
        applyGameArea(received);
        expect(isLakeConstance(polyGeoJSON.get())).toBe(true);
        expect(areaText(before, received)).toMatch(/to Lake Constance$/);
    });

    it("gives every station a type, also in lists saved before", async () => {
        go(lakeConstanceArea());
        // Saved lists hold no types
        expect(customStations.get()[0]).not.toHaveProperty("types");
        const kinds = new Map(
            (await loadAllStations()).map((x) => [
                x.properties.name,
                kindsOf(x),
            ]),
        );
        expect(kinds.get("Meersburg (ferry)")).toEqual(["Ferry stop"]);
        expect(kinds.get("Romanshorn")).toEqual([
            "Train station",
            "Ferry stop",
        ]);
        expect(kinds.get("Spisertor")).toEqual(["Light rail stop"]);
        expect(kinds.get("Mühlegg")).toEqual(["Funicular stop"]);
        expect(kinds.get("St. Gallen")).toEqual(["Train station"]);
        expect([...kinds.values()].flat()).not.toContain("Stop");
        expect(listedTags("added-1")).toEqual({});
    });

    it("switches a type as a whole and back", () => {
        const start = lakeConstanceStations().disabledStations;
        expect(LAKE_TYPES).toHaveLength(5);
        for (const type of LAKE_TYPES) {
            expect(isTypeOn(type, start)).toBe(true);
            const { off } = switchType(type, false, start);
            const without = [...start, ...off!];
            expect(isTypeOn(type, without)).toBe(false);
            const { on } = switchType(type, true, without);
            // Those with trains on a few days stay out
            expect(without.filter((x) => !on!.includes(x)).sort()).toEqual(
                [...start].sort(),
            );
        }
    });

    it("keeps a train station when only its ferry goes", () => {
        const start = lakeConstanceStations().disabledStations;
        const noFerry = [...start, ...switchType("Ferry", false, start).off!];
        expect(typeCount("Ferry", noFerry)).toEqual({ all: 4, on: 2 });
        const noTrain = [
            ...noFerry,
            ...switchType("Train", false, noFerry).off!,
        ];
        expect(typeCount("Ferry", noTrain).on).toBe(0);
    });
});
