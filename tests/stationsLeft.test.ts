import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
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
});
const { loadStations } = vi.hoisted(() => ({ loadStations: vi.fn() }));
vi.mock("@/maps/stations", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/stations")>()),
    loadStations,
}));

import { computeZones } from "@/components/hider/zones";
import {
    hidingRadius,
    hidingRadiusUnits,
    mapGeoJSON,
    mapGeoLocation,
    questions,
} from "@/lib/context";
import { INITIAL_HIDER } from "@/lib/hider";
import { affectsArea, answerChoices, currentAnswerId } from "@/maps/answers";
import { BLANK_GEOJSON } from "@/maps/api";
import { combineAreas, computeQuestionArea } from "@/maps/engine";
import { holedMask } from "@/maps/geo-utils";
import { automaticBasis, determineHiderAnswer } from "@/maps/hiderAnswer";
import { questionSchema } from "@/maps/schema";

/** The same numbers in every run. */
let seed = 1;
const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
};
const between = (a: number, b: number) => a + random() * (b - a);
const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
const spot = () => ({ lat: between(49.5, 50.05), lng: between(5.95, 6.35) });

const AREA = turf.featureCollection([
    turf.bboxPolygon([5.9, 49.45, 6.4, 50.1]),
]) as any;
const RADIUS = 1;
const NAMES = "Alzingen Berchem Colmar Dudelange Esch Fentange Gilsdorf".split(
    " ",
);

const place = (at: { lat: number; lng: number }, i: number, name: string) =>
    ({
        ...turf.point([at.lng, at.lat]),
        properties: { id: `node/${i}`, name, railway: "station" },
    }) as any;

const museums = Array.from({ length: 9 }, (_, i) => ({ id: i + 1, ...spot() }));

beforeEach(() => {
    vi.stubGlobal("fetch", async (url: string) => {
        const text = decodeURIComponent(String(url));
        if (!text.includes('"tourism"="museum"')) {
            return new Response("", { status: 504 });
        }
        return new Response(
            JSON.stringify({
                elements: museums.map(({ id, lat, lng }) => ({
                    type: "node",
                    id,
                    lat,
                    lon: lng,
                    tags: { name: `Museum ${id}`, tourism: "museum" },
                })),
            }),
        );
    });
    const location = mapGeoLocation.get();
    mapGeoLocation.set({
        ...location,
        properties: { ...location.properties, countrycode: "LU" },
    });
    hidingRadius.set(RADIUS);
    hidingRadiusUnits.set("kilometers");
    mapGeoJSON.set(AREA);
});

let key = 0;
const parse = (id: string, data: object) =>
    questionSchema.parse({ id, key: ++key, data }) as any;

const KINDS = [
    (at: any) =>
        parse("radius", {
            ...at,
            radius: pick([2, 5, 10, 15]),
            unit: "kilometers",
        }),
    (at: any) => {
        const b = spot();
        return parse("thermometer", {
            latA: at.lat,
            lngA: at.lng,
            latB: b.lat,
            lngB: b.lng,
        });
    },
    (at: any) =>
        parse("tentacles", {
            ...at,
            radius: 25,
            unit: "kilometers",
            locationType: "museum",
        }),
    (at: any) => parse("matching", { ...at, type: "museum" }),
    (at: any) => parse("measuring", { ...at, type: "museum" }),
    (at: any) =>
        parse("matching", { ...at, type: "zone", cat: { adminLevel: 8 } }),
    (at: any) =>
        parse("matching", {
            ...at,
            type: "letter-zone",
            cat: { adminLevel: 6 },
        }),
    (at: any) =>
        parse("measuring", {
            ...at,
            type: "admin-measure",
            cat: { adminLevel: 6 },
        }),
    (at: any) =>
        parse("matching", { ...at, type: "same-first-letter-station" }),
    (at: any) => parse("matching", { ...at, type: "same-length-station" }),
];

const signal = new AbortController().signal;

const answerAt = (q: any, stop: any, spotAt: any, basis: "station" | "spot") =>
    determineHiderAnswer(
        q,
        {
            ...INITIAL_HIDER,
            enabled: true,
            endgame: basis === "spot" ? "on" : "off",
            station: {
                id: stop.properties.id,
                name: stop.properties.name,
                lng: stop.geometry.coordinates[0],
                lat: stop.geometry.coordinates[1],
            },
            spot: { ...spotAt, updatedAt: 0 },
        },
        RADIUS,
        "kilometers",
    );

/** The eliminated area, as `Map.tsx` works it out. */
const maskOf = async (list: any[]) => {
    const areas = await Promise.all(
        list
            .filter(affectsArea)
            .map((q) => computeQuestionArea(q, AREA, signal)),
    );
    const left = combineAreas(AREA, areas);
    return left ? turf.featureCollection([holedMask(left)!]) : BLANK_GEOJSON;
};

const answer = async (q: any, stop: any, at: any, basis: any) => {
    const found = await answerAt(q, stop, at, basis);
    if (found.status !== "ok") return null;
    // Through the choices, as the seekers get it
    const choice = (await answerChoices(q)).find(
        (x) => x.id === found.answerId,
    )!;
    return { ...q, data: { ...q.data, ...choice.patch, answered: true } };
};

describe("the stations still possible", () => {
    it("keep the true one, and lose those with another answer", async () => {
        let removed = 0;
        for (let round = 0; round < 5; round++) {
            const stations = Array.from({ length: 30 }, (_, i) =>
                place(
                    spot(),
                    i,
                    `${pick(NAMES)} ${pick(["", "Gare", "Nord"])}`,
                ),
            );
            // One station has two locations
            const other = turf.destination(stations[0], 0.6, 90);
            const twin = place(
                {
                    lng: other.geometry.coordinates[0],
                    lat: other.geometry.coordinates[1],
                },
                99,
                stations[0].properties.name,
            );
            const list = [
                { ...stations[0], stops: [stations[0], twin] },
                ...stations.slice(1),
            ];
            loadStations.mockResolvedValue(list);

            const home = round % 5 === 0 ? twin : pick(stations);
            const [lng, lat] = turf.destination(
                home,
                between(0, RADIUS * 0.95),
                between(-180, 180),
            ).geometry.coordinates;
            const mine = { lat, lng };

            const asked: any[] = [];
            for (let i = 0; i < 6; i++) {
                // Now and then the seekers are in the zone: the endgame
                const from =
                    i > 3 && round % 2
                        ? { lat: lat + 0.002, lng: lng + 0.002 }
                        : spot();
                const q = pick(KINDS)(from);
                const basis = automaticBasis(
                    q,
                    [
                        {
                            lng: home.geometry.coordinates[0],
                            lat: home.geometry.coordinates[1],
                        },
                    ],
                    RADIUS,
                    "kilometers",
                );
                const done = await answer(q, home, mine, basis);
                if (done) asked.push(done);
            }
            questions.set(asked);
            const mask = await maskOf(asked);
            const { circles, notices } = await computeZones(mask, signal);
            expect(notices).toEqual([]);
            const left = circles.flatMap((c) =>
                (c.properties.stops ?? [c.properties]).map(
                    (x) => x.properties.id,
                ),
            );
            expect(left).toContain(home.properties.id);

            for (const stop of [...stations, twin]) {
                const at = {
                    lng: stop.geometry.coordinates[0],
                    lat: stop.geometry.coordinates[1],
                };
                const wrong = [];
                for (const q of asked) {
                    const stops =
                        stop === twin || stop === stations[0]
                            ? [stations[0], twin]
                            : [stop];
                    const near = stops.some(
                        (x) =>
                            turf.distance(x, [
                                q.data.lngB ?? q.data.lng,
                                q.data.latB ?? q.data.lat,
                            ]) <
                            RADIUS + 0.25,
                    );
                    if (near) continue;
                    const own = await answerAt(q, stop, at, "station");
                    if (
                        own.status === "ok" &&
                        !own.closeCall &&
                        own.answerId !== currentAnswerId(q)
                    ) {
                        wrong.push(q);
                    }
                }
                if (!wrong.length) continue;
                removed++;
                expect(left).not.toContain(stop.properties.id);
            }
        }
        expect(removed).toBeGreaterThan(40);
    }, 180_000);

    it("ignore a zone which only reaches into the area left", async () => {
        // 5.3 km away: outside the radar, though its zone reaches in
        const near = place({ lat: 49.6, lng: 6.0725 }, 1, "Near");
        const far = place({ lat: 49.6, lng: 6.0 }, 2, "Far");
        loadStations.mockResolvedValue([near, far]);
        const q = parse("radius", {
            lat: 49.6,
            lng: 6.0,
            radius: 5,
            unit: "kilometers",
            within: true,
            answered: true,
        });
        questions.set([q]);
        const { circles } = await computeZones(await maskOf([q]), signal);
        expect(circles.map((c) => c.properties.properties.id)).toEqual([
            "node/2",
        ]);
    });
});
