import { readFile } from "node:fs/promises";
import { join } from "node:path";

import * as turf from "@turf/turf";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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

import { packById, readyArea } from "@/lib/areas";
import { mapGeoJSON, polyGeoJSON } from "@/lib/context";
import { possibleAnswers } from "@/maps/answers";
import { findAdminBoundary } from "@/maps/api";
import {
    areaBorders,
    areaCountries,
    areaDivision,
    areaLands,
    areaZoneAt,
    areaZoneById,
    zonePackAt,
} from "@/maps/areaZones";
import { splitAtBorders } from "@/maps/geo-utils";
import {
    metresToForeign,
    metresToNearest,
    splitByForeign,
} from "@/maps/geo-utils/many";
import { planeAround } from "@/maps/geo-utils/plane";
import { readTopology } from "@/maps/heavy/land";
import { determineHiderAnswer } from "@/maps/hiderAnswer";
import { natureBoundary, natureName } from "@/maps/nature";
import { nearestShape, type Shape } from "@/maps/nearestShape";
import { questionSchema } from "@/maps/schema";

const ID = "lake-constance";
const lake = packById(ID)!;
const LEVELS = [2, 4, 6, 8] as const;

type Spot = { lat: number; lng: number };
const stations = lake.ready!.stations;
const station = (name: string) => stations.find((x) => x.name === name)!;
const zoneName = async (at: Spot, level: number) =>
    (await areaZoneAt(ID, at.lat, at.lng, level))?.properties.name;

/** Metres to the nearest of some lines, on a flat map. */
const distanceTo = (lines: number[][][]) => {
    const { toPlane } = planeAround(9.4, 47.5);
    const flat: number[] = [];
    for (const line of lines) {
        const at = line.map((x) => toPlane(x as [number, number]));
        for (let i = 1; i < at.length; i++) flat.push(...at[i - 1], ...at[i]);
    }
    return ({ lat, lng }: Spot) => {
        const [x, y] = toPlane([lng, lat]);
        let nearest = Infinity;
        for (let i = 0; i < flat.length; i += 4) {
            const dx = flat[i + 2] - flat[i];
            const dy = flat[i + 3] - flat[i + 1];
            const px = x - flat[i];
            const py = y - flat[i + 1];
            const t = (px * dx + py * dy) / (dx * dx + dy * dy || 1);
            const on = Math.max(0, Math.min(1, t));
            nearest = Math.min(nearest, Math.hypot(px - on * dx, py - on * dy));
        }
        return nearest;
    };
};

const holds = (area: any, { lat, lng }: Spot) =>
    !!area && turf.booleanPointInPolygon([lng, lat], area);

const game = readyArea(lake) as any;

beforeAll(() => {
    // As once the manifest says so
    lake.zones = true;
});

beforeEach(() => {
    polyGeoJSON.set(game);
    mapGeoJSON.set(game);
    // No map server at all; the world's countries are a file of the app
    vi.stubGlobal("fetch", async (url: string) =>
        String(url).includes("countries10")
            ? new Response(
                  await readFile(join(__dirname, "../public/countries10.json")),
              )
            : new Response("", { status: 504 }),
    );
});

describe("the zones around the lake", () => {
    it("have every station and every pier at every level", async () => {
        const places = JSON.parse(
            await readFile(
                join(__dirname, `../public/areas/${ID}/places.json`),
                "utf-8",
            ),
        );
        const piers = places.points.pier.map(([, name, lat, lng]: any) => ({
            name,
            lat,
            lng,
        }));
        for (const level of LEVELS) {
            const missing = [];
            for (const at of [...stations, ...piers]) {
                if (!(await zoneName(at, level))) missing.push(at.name);
            }
            expect([level, missing]).toEqual([level, []]);
        }
    });

    it("let the next larger zone stand in", async () => {
        const vaduz = { lat: 47.1688, lng: 9.5104 };
        expect(await zoneName(vaduz, 2)).toBe("Liechtenstein");
        expect(await zoneName(vaduz, 4)).toBe("Liechtenstein");
        expect(await zoneName(vaduz, 6)).toBe("Oberland");
        const appenzell = { lat: 47.3305, lng: 9.4095 };
        expect(await zoneName(appenzell, 4)).toBe("Appenzell Innerrhoden");
        expect(await zoneName(appenzell, 6)).toBe("Appenzell Innerrhoden");
    });

    it("have short names, and piers belong to their town", async () => {
        expect(await zoneName(station("Romanshorn"), 2)).toBe("Schweiz");
        expect(await zoneName(station("Meersburg (ferry)"), 8)).toBe(
            "Meersburg",
        );
        expect(await zoneName(station("Konstanz-Staad (ferry)"), 6)).toBe(
            "Landkreis Konstanz",
        );
    });

    it("leave games alone which go beyond the area", async () => {
        const { lat, lng } = station("Konstanz");
        expect(zonePackAt(lat, lng)).toBe(lake);
        polyGeoJSON.set(
            turf.featureCollection([turf.bboxPolygon([7, 46, 11, 49])]) as any,
        );
        expect(zonePackAt(lat, lng)).toBeUndefined();
        polyGeoJSON.set(null);
        expect(zonePackAt(lat, lng)).toBeUndefined();
        // A game in all of Germany must not get the part that is known here
        expect(await areaZoneById(51477)).toBeUndefined();
    });
});

describe("the borders around the lake", () => {
    const metres = async (level: number) =>
        distanceTo((await areaBorders(ID, level)).geometry.coordinates);

    it("count where they were agreed, not in the Obersee", async () => {
        const away = await metres(2);
        // On the line in the middle of the Obersee, which is only technical
        expect(away({ lat: 47.6067, lng: 9.35 })).toBeGreaterThan(8000);
        expect(away({ lat: 47.5419, lng: 9.5587 })).toBeGreaterThan(4000);
        // In the Untersee, in the funnel of Konstanz and at the Leiblach
        expect(away({ lat: 47.6549, lng: 8.8754 })).toBeLessThan(20);
        expect(away({ lat: 47.6555, lng: 9.19 })).toBeLessThan(200);
        expect(away({ lat: 47.5341, lng: 9.7309 })).toBeLessThan(20);
        // The Überlinger See is all German
        expect(away({ lat: 47.74, lng: 9.17 })).toBeGreaterThan(5000);
    });

    it("split the whole area as the distances do", async () => {
        for (const level of LEVELS) {
            const away = await metres(level);
            const division = await areaDivision(ID, level);
            for (const distance of [30, 700, 4000, 15000, 40000]) {
                const split = (await splitAtBorders(
                    division as any,
                    distance,
                    game,
                ))!;
                const wrong: string[] = [];
                let checked = 0;
                for (let i = 0; i < 40; i++) {
                    for (let j = 0; j < 30; j++) {
                        const at = {
                            lng: 8.53 + (i * 1.7) / 40,
                            lat: 46.85 + (j * 1.24) / 30,
                        };
                        if (!holds(game.features[0], at)) continue;
                        const gap = away(at) - distance;
                        // 10 m of the split, 5 m beside an open end
                        if (Math.abs(gap) < 16 + distance / 1000) continue;
                        checked++;
                        const nearer = holds(split.closer, at);
                        if (
                            nearer !== gap < 0 ||
                            nearer === holds(split.farther, at)
                        ) {
                            wrong.push(`${at.lng}, ${at.lat}: ${gap}`);
                        }
                    }
                }
                expect(checked).toBeGreaterThan(300);
                expect([level, distance, wrong]).toEqual([level, distance, []]);
            }
        }
    }, 240_000);

    it("count the other shore of the Obersee as well", async () => {
        const lands = (await areaLands(ID))!;
        const km = (name: string) =>
            metresToForeign(lands, station(name)) / 1000;
        expect(km("Friedrichshafen Stadt")).toBeCloseTo(11.4, 0);
        expect(km("Romanshorn")).toBeCloseTo(10.7, 0);
        // Beside an agreed one, nothing changes
        const borders = await areaBorders(ID, 2);
        for (const name of ["Konstanz", "Schaan-Vaduz"]) {
            const at = station(name);
            const line = metresToNearest([borders], at);
            expect(km(name) * 1000, name).toBeCloseTo(line, -2);
        }
    });

    it("draw what those distances say", async () => {
        const lands = (await areaLands(ID))!;
        const spots = [];
        for (let i = 0; i < 26; i++) {
            for (let j = 0; j < 20; j++) {
                const at = {
                    lng: 8.53 + (i * 1.7) / 26,
                    lat: 46.85 + (j * 1.24) / 20,
                };
                if (holds(game.features[0], at)) spots.push(at);
            }
        }
        const away = spots.map((x) => metresToForeign(lands, x));
        for (const name of [
            "Friedrichshafen Stadt",
            "Konstanz",
            "Romanshorn",
            "Aulendorf",
        ]) {
            const seekers = station(name);
            const theirs = metresToForeign(lands, seekers);
            const { closer, further } = splitByForeign(
                lands,
                seekers,
                game.features[0],
            );
            const wrong = spots.filter((at, i) => {
                // What the app calls a close call
                if (Math.abs(away[i] - theirs) < theirs * 0.02 + 20) return;
                const nearer = away[i] < theirs;
                return (
                    holds(closer, at) !== nearer ||
                    holds(further, at) === nearer
                );
            });
            expect([name, wrong]).toEqual([name, []]);
        }
    }, 120_000);

    it("give the hider the answer that the map draws", async () => {
        const seekers = station("Friedrichshafen Stadt");
        const ask = (level: number, type: string) =>
            questionSchema.parse({
                id: type === "zone" ? "matching" : "measuring",
                key: 1,
                data: {
                    lat: seekers.lat,
                    lng: seekers.lng,
                    type,
                    cat: { adminLevel: level },
                },
            }) as any;
        for (const [level, type] of [
            [2, "admin-measure"],
            [4, "admin-measure"],
            [2, "zone"],
            [4, "zone"],
        ] as const) {
            const question = ask(level, type);
            const answers = await possibleAnswers(question, game);
            for (const name of [
                "Lindau-Insel",
                "Schaan-Vaduz",
                "Romanshorn",
                "Bregenz",
                "Meersburg (ferry)",
                "Rorschach Hafen",
                "Konstanz",
            ]) {
                const at = station(name);
                expect(at, name).toBeTruthy();
                const answer = (await determineHiderAnswer(
                    question,
                    { station: at, basisOverrides: {}, endgame: "off" } as any,
                    1,
                    "kilometers",
                )) as any;
                expect([name, answer.status]).toEqual([name, "ok"]);
                const area = answers.find(
                    (x: any) => x.id === answer.answerId,
                )?.area;
                expect(holds(area, at), `${type} ${level} ${name}`).toBe(true);
            }
        }
    }, 120_000);

    it("have a country for a pin on the water", async () => {
        // From the ferry in the Obersee, on either side of the technical line
        const north = { lat: 47.63, lng: 9.43 };
        const south = { lat: 47.585, lng: 9.4 };
        const name = async ({ lat, lng }: Spot) =>
            (await findAdminBoundary(lat, lng, 2)).properties.name;
        expect(await name(north)).toBe("Deutschland");
        expect(await name(south)).toBe("Schweiz");
    });
});

describe("the nearest foreign country at the lake", () => {
    it("counts only land in the Obersee, islands too", async () => {
        const countries = (await areaCountries(ID))!;
        const at = (lng: number, lat: number) =>
            countries.filter((x) => nearestShape([x], { lat, lng })!.km === 0);
        expect(at(9.4, 47.62)).toEqual([]);
        expect(at(9.6835, 47.5462).map((x) => x.name)).toEqual(["Germany"]);
        expect(at(9.195, 47.705).map((x) => x.name)).toEqual(["Germany"]);
        // As the crow flies to the other shore
        const { km, shape } = nearestShape(
            countries,
            station("Romanshorn"),
            true,
        )!;
        expect(shape.name).toBe("Germany");
        expect(km).toBeGreaterThan(8);
    });

    it("is never one beyond the four", async () => {
        const topology = JSON.parse(
            await readFile(
                join(__dirname, "../public/countries10.json"),
                "utf-8",
            ),
        );
        const polygons = readTopology(topology);
        const own = (await areaCountries(ID))!;
        const others: Shape[] = topology.objects.countries.geometries
            .map((x: any) => ({
                name: x.properties.name,
                polygons: polygons(x),
            }))
            .filter((x: Shape) => ["France", "Italy"].includes(x.name));
        expect(others).toHaveLength(2);
        let least = Infinity;
        for (const [lng, lat] of lake.ready!.outline) {
            const near = nearestShape(own, { lat, lng }, true)!.km;
            const far = nearestShape(others, { lat, lng })!.km;
            least = Math.min(least, far - near);
        }
        // That file is up to 1 km off
        expect(least).toBeGreaterThan(5);
    });

    it("draws what it says, in English as elsewhere", async () => {
        const pin = station("Friedrichshafen Stadt");
        const start = performance.now();
        const name = await natureName("foreign-country", pin);
        const area = await natureBoundary("foreign-country", pin);
        // On a phone it runs beside the page, but nobody waits for minutes
        expect(performance.now() - start).toBeLessThan(15_000);
        const own = (await areaCountries(ID))!;
        const wrong = stations.filter(
            (at) =>
                (nearestShape(own, at, true)!.shape.name === name) !==
                holds(area, at),
        );
        expect(name).toBe("Switzerland");
        // The area is drawn in steps of about 2 km
        expect(wrong.length).toBeLessThan(4);
    }, 120_000);
});

describe("the shore", () => {
    it("is near on the islands and fits a phone", async () => {
        const { lines } = JSON.parse(
            await readFile(
                join(__dirname, `../public/areas/${ID}/places.json`),
                "utf-8",
            ),
        );
        const away = distanceTo(lines.shore);
        expect(away(station("Lindau-Insel"))).toBeLessThan(150);
        expect(away(station("Meersburg (ferry)"))).toBeLessThan(150);
        expect(away(station("Ravensburg"))).toBeGreaterThan(10_000);
        expect(JSON.stringify(lines.shore).length).toBeLessThan(150_000);
    });
});
