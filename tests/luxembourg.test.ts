import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const stores = vi.hoisted(() => {
    const stores = new Map<string, Map<string, Response>>();
    (globalThis as any).caches = {
        open: async (name: string) => {
            if (!stores.has(name)) stores.set(name, new Map());
            const store = stores.get(name)!;
            return {
                match: async (url: string) => store.get(url)?.clone(),
                put: async (url: string, r: Response) => void store.set(url, r),
                delete: async (url: string) => store.delete(url),
                keys: async () => [...store.keys()],
            };
        },
    };
    return stores;
});

import {
    defaultZoneLevel,
    inPack,
    noZoneReason,
    packById,
    zoneNoun,
} from "@/lib/areas";
import { mapGeoJSON, mapGeoLocation } from "@/lib/context";
import { placeDetail, placeKind } from "@/maps/api/geo";
import { findAdminBoundary } from "@/maps/api/overpass";
import { areaBorders, areaZoneAt, areaZonesByLetter } from "@/maps/areaZones";
import { arcBufferToPoint } from "@/maps/geo-utils";
import { determineHiderAnswer } from "@/maps/hiderAnswer";
import { determineMatchingBoundary } from "@/maps/questions/matching";
import {
    bordersNearArea,
    determineMeasuringBoundary,
} from "@/maps/questions/measuring";
import { hasNone } from "@/maps/questions/none";
import { findPinZone, findReference } from "@/maps/reference";
import { questionSchema } from "@/maps/schema";

const inLuxembourg = (lat: number, lng: number) =>
    inPack(packById("luxembourg")!, lat, lng);
const luxembourgBorders = (level: number) => areaBorders("luxembourg", level);
const luxembourgZoneAt = (lat: number, lng: number, level: number) =>
    areaZoneAt("luxembourg", lat, lng, level);
const luxembourgZonesByLetter = (level: number, letter: string) =>
    areaZonesByLetter("luxembourg", level, letter);

let requests = 0;

beforeEach(() => {
    requests = 0;
    stores.forEach((store) => store.clear());
    // No server is reachable: everything has to come from the app's own file
    vi.stubGlobal("fetch", async () => {
        requests++;
        return new Response("", { status: 504 });
    });
    const place = mapGeoLocation.get();
    mapGeoLocation.set({
        ...place,
        properties: { ...place.properties, countrycode: "LU" },
    });
});

const hamilius = { lat: 49.6114, lng: 6.1262 };
const gare = { lat: 49.5999, lng: 6.1342 };
const kirchberg = { lat: 49.629, lng: 6.161 };
const esch = { lat: 49.4958, lng: 5.9806 };
const echternach = { lat: 49.8117, lng: 6.4217 };
const clervaux = { lat: 50.0546, lng: 6.0314 };

const question = (type: string, adminLevel: number, pin = hamilius) =>
    questionSchema.parse({
        id: type === "admin-measure" ? "measuring" : "matching",
        data: { ...pin, type, cat: { adminLevel } },
    });

const hider = (question: any, at: { lat: number; lng: number }) =>
    determineHiderAnswer(
        question,
        {
            station: { id: "node/1", name: "A", ...at },
            basisOverrides: {},
            endgame: "off",
        } as any,
        0.5,
        "kilometers",
    ) as Promise<any>;

const nameAt = async (pin: typeof hamilius, level: any) =>
    (await findAdminBoundary(pin.lat, pin.lng, level))?.properties.name;

describe("zones in Luxembourg", () => {
    it("knows what is inside the country", () => {
        for (const [lat, lng] of [
            [49.6114, 6.1262],
            [49.4958, 5.9806],
            [49.8475, 6.1042],
            [50.0546, 6.0314],
            [49.714, 6.499],
        ]) {
            expect(inLuxembourg(lat, lng)).toBe(true);
        }
        expect(inLuxembourg(49.684, 5.816)).toBe(false); // Arlon
        expect(inLuxembourg(49.75, 6.64)).toBe(false); // Trier
        expect(inLuxembourg(35.68, 139.76)).toBe(false);
    });

    it("names levels and leaves other countries as they were", () => {
        expect(zoneNoun(49.61, 6.12, 8)).toBe("commune");
        expect(zoneNoun(49.61, 6.12, 9)).toBe("city quarter");
        expect(zoneNoun(35.68, 139.76, 4)).toBe("zone, level 4");
        expect(defaultZoneLevel(49.61, 6.12, 3)).toBe(8);
        expect(defaultZoneLevel(35.68, 139.76, 3)).toBe(3);
        expect(noZoneReason(49.61, 6.12, 3)).toContain("no level 3");
        expect(noZoneReason(35.68, 139.76, 3)).toBeNull();
    });

    it("finds the real zones without a server", async () => {
        const levels = [2, 6, 8, 9];
        const names = (pin: typeof hamilius) =>
            Promise.all(levels.map((level) => nameAt(pin, level)));
        expect(await names(hamilius)).toEqual([
            "Luxembourg",
            "Luxembourg",
            "Luxembourg",
            "Ville-Haute",
        ]);
        expect((await names(gare))[3]).toBe("Gare");
        expect((await names(kirchberg))[3]).toBe("Kirchberg");
        expect(await names(esch)).toEqual([
            "Luxembourg",
            "Esch-sur-Alzette",
            "Esch-sur-Alzette",
            undefined,
        ]);
        expect((await names(echternach)).slice(1, 3)).toEqual([
            "Echternach",
            "Echternach",
        ]);
        expect((await names(clervaux)).slice(1, 3)).toEqual([
            "Clervaux",
            "Clervaux",
        ]);
        expect(await nameAt(hamilius, 3)).toBeUndefined();
        expect(requests).toBe(0);
    });

    it("has every zone, side by side", async () => {
        const all = async (level: number) =>
            (
                await Promise.all(
                    [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) =>
                        luxembourgZonesByLetter(level, letter),
                    ),
                )
            ).flat();
        const [land, cantons, communes, quarters] = await Promise.all(
            [2, 6, 8, 9].map(all),
        );
        expect([cantons, communes, quarters].map((x) => x.length)).toEqual([
            12, 100, 24,
        ]);
        const area = (zones: any[]) =>
            zones.reduce((sum, zone) => sum + turf.area(zone), 0) / 1e6;
        expect(area(land)).toBeGreaterThan(2560);
        expect(area(land)).toBeLessThan(2610);
        expect(area(communes) / area(land)).toBeCloseTo(1, 1);
        const city = communes.filter((x) => x.properties.name === "Luxembourg");
        expect(area(quarters) / area(city)).toBeCloseTo(1, 2);

        const [west, south, east, north] = turf.bbox(city[0]);
        let inside = 0;
        for (let i = 1; i < 20; i++) {
            for (let j = 1; j < 20; j++) {
                const lng = west + ((east - west) * i) / 20;
                const lat = south + ((north - south) * j) / 20;
                const commune = await luxembourgZoneAt(lat, lng, 8);
                const quarter = await luxembourgZoneAt(lat, lng, 9);
                expect(!!quarter).toBe(
                    commune?.properties.name === "Luxembourg",
                );
                if (quarter) inside++;
            }
        }
        expect(inside).toBeGreaterThan(100);
    });

    it("compares first letters without the word Canton", async () => {
        expect((await findPinZone(question("letter-zone", 6)))?.id).toBe("L");
        expect((await findReference(question("zone", 6)))?.name).toBe(
            "Luxembourg",
        );
    });

    it("gives the hider the same answer as the map", async () => {
        const places = [hamilius, gare, kirchberg, esch, echternach, clervaux];
        for (const level of [2, 6, 8, 9]) {
            for (const type of ["zone", "letter-zone"]) {
                const q: any = question(type, level);
                const area: any = await determineMatchingBoundary(q.data);
                for (const at of places) {
                    const answer = await hider(q, at);
                    if (level === 9 && places.indexOf(at) > 2) {
                        expect(answer.status).toBe("unknown");
                        expect(answer.message).toContain("city quarter");
                        continue;
                    }
                    const inside = turf.booleanPointInPolygon(
                        [at.lng, at.lat],
                        area,
                    );
                    expect(answer.answerId).toBe(inside ? "same" : "different");
                }
            }
        }
        expect(requests).toBe(0);
    });

    it("measures to every border of the level", async () => {
        for (const level of [6, 8, 9]) {
            const q: any = question("admin-measure", level);
            const [lines]: any = await determineMeasuringBoundary(q.data);
            expect(lines.geometry.type).toBe("MultiLineString");
        }
        // The hider stands on a commune border far from the seekers' own zone
        const lines = await luxembourgBorders(8);
        const [lng, lat] = turf
            .coordAll(lines)
            .find(([x, y]) => inLuxembourg(y, x) && y > 49.9)!;
        const answer = await hider(question("admin-measure", 8), { lat, lng });
        expect(answer.answerId).toBe("closer");
        expect(requests).toBe(0);
    });

    it("has no border where none is in the game area", async () => {
        const capital = { lat: 49.611, lng: 6.13 };
        const city = turf.bboxPolygon([6.11, 49.6, 6.15, 49.62]);
        const whole = turf.bboxPolygon([5.7, 49.4, 6.6, 50.2]);
        const q: any = question("admin-measure", 2);
        mapGeoJSON.set(turf.featureCollection([city]) as any);
        try {
            expect(await hasNone(q)).toBe(true);
            expect(await hider(q, capital)).toMatchObject({ answerId: "none" });
            mapGeoJSON.set(turf.featureCollection([whole]) as any);
            expect(await hasNone(q)).toBe(false);
            expect((await hider(q, capital)).answerId).not.toBe("none");
        } finally {
            mapGeoJSON.set(null);
        }
    });

    it("measures only near the play area, with the same result there", async () => {
        const area = turf.bboxPolygon([6.07, 49.56, 6.2, 49.655]);
        const borders = await luxembourgBorders(6);
        for (const pin of [hamilius]) {
            const near = bordersNearArea(borders, area, pin.lat, pin.lng);
            expect(turf.coordAll(near).length).toBeLessThan(
                turf.coordAll(borders).length / 2,
            );
            const [some, all] = await Promise.all(
                [near, borders].map(async (lines) => {
                    const part = turf.intersect(
                        turf.featureCollection<any>([
                            area,
                            await arcBufferToPoint(
                                turf.featureCollection([lines]) as any,
                                pin.lat,
                                pin.lng,
                            ),
                        ]),
                    );
                    return part ? turf.area(part) : 0;
                }),
            );
            expect(Math.abs(some - all)).toBeLessThan(turf.area(area) / 1000);
        }
    }, 180_000);

    it("says so when a level does not exist here", async () => {
        const q: any = question("zone", 3);
        expect((await hider(q, gare)).message).toContain("no level 3");
    });
});

describe("search results with the same name", () => {
    const result = (
        name: string,
        osm_key: string,
        osm_value: string,
        type: string,
        extra = {},
    ) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [0, 0] as [number, number] },
        properties: {
            osm_type: "R" as const,
            osm_id: 1,
            countrycode: "LU",
            name,
            osm_key,
            osm_value,
            type,
            ...extra,
        },
    });

    it("tells country, city and province apart", () => {
        const kinds = [
            result("Luxembourg", "place", "country", "country"),
            result("Luxembourg", "place", "city", "city"),
            result("Luxembourg", "boundary", "administrative", "state"),
            result("Utrecht", "boundary", "administrative", "city"),
            result("Utrecht", "place", "state", "state"),
            result("Canton Echternach", "place", "county", "county"),
        ].map(placeKind);
        expect(kinds).toEqual([
            "Country",
            "City",
            "Province or state",
            "Municipality",
            "State or region",
            "Canton",
        ]);
    });

    it("shows where each is and how big", () => {
        const city = result("Luxembourg", "place", "city", "city", {
            country: "Luxembourg",
            county: "Canton Luxembourg",
            extent: [49.65, 6.07, 49.56, 6.2],
        });
        expect(placeDetail(city)).toBe(
            "Canton Luxembourg, Luxembourg · about 9 × 10 km",
        );
    });
});
