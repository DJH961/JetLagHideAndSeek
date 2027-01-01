import { readFileSync } from "node:fs";

import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getOverpassData, cacheFetch } = vi.hoisted(() => ({
    getOverpassData: vi.fn(),
    cacheFetch: vi.fn(),
}));
vi.mock("@/maps/api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/api")>()),
    getOverpassData,
    cacheFetch,
}));

import {
    AREA_PACKS,
    isTypeOn,
    packById,
    readyArea,
    readyStations,
    type Ship,
    switchType,
    typeCount,
} from "@/lib/areas";
import {
    customStations,
    disabledStations,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mergeDuplicates,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import { gameClock, isLocked } from "@/lib/game/ledger";
import {
    dropProposals,
    proposals,
    proposeStations,
} from "@/lib/game/proposals";
import { INITIAL_HIDER } from "@/lib/hider";
import { applyStations } from "@/lib/share/mapState";
import { room } from "@/lib/share/roomSession";
import { hasSwitch, isShipOn, shipChange, shipLinesOff } from "@/lib/ships";
import { determineHiderAnswer } from "@/maps/hiderAnswer";
import {
    askedAbout,
    linesAt,
    lineText,
    loadLines,
    transportsAt,
} from "@/maps/lines";
import { questionSchema } from "@/maps/schema";
import { loadAllStations, loadStations } from "@/maps/stations";

const pack = packById("lake-constance")!;
const shipped = pack.ships;

/** A few real stops, whatever the area itself offers. */
const stop = (id: number, name: string, lat: number, lng: number) => ({
    id: `node/${id}`,
    name,
    lat,
    lng,
});
const REICHENAU = stop(263765368, "Reichenau (island)", 47.68954, 9.05429);
const MANNENBACH = {
    ...stop(52177312, "Mannenbach-Salenstein", 47.6754, 9.04728),
    at: "node/2486375610",
};
const SHIPS: Ship[] = [
    {
        id: "ferry",
        name: "Car ferry",
        ticket: "included",
        lines: ["Ferry Konstanz-Meersburg"],
        stops: [
            stop(1944950861, "Konstanz-Staad (ferry)", 47.6823, 9.2117),
            stop(528141312, "Meersburg (ferry)", 47.6949, 9.2645),
        ],
    },
    {
        id: "rhine",
        name: "Untersee and Rhine",
        ticket: "extra",
        lines: ["Ship Kreuzlingen-Schaffhausen"],
        stops: [
            REICHENAU,
            MANNENBACH,
            stop(277747264, "Gaienhofen", 47.67831, 8.9833),
            {
                ...stop(277742975, "Büsingen", 47.69537, 8.6932),
                off: true,
            },
        ],
    },
    {
        id: "untersee",
        name: "Radolfzell-Reichenau",
        ticket: "extra",
        lines: ["Ship Radolfzell-Reichenau"],
        stops: [
            stop(295077312, "Iznang", 47.718, 8.96221),
            MANNENBACH,
            REICHENAU,
        ],
    },
    {
        id: "catamaran",
        name: "Catamaran",
        ticket: "extra",
        lines: ["Catamaran Konstanz-Friedrichshafen"],
        stops: [
            {
                ...stop(281211321, "Pier 5", 47.66057, 9.17967),
                at: "node/939682216",
            },
            {
                ...stop(274071083, "Pier 1", 47.64978, 9.48283),
                at: "node/6753150651",
            },
        ],
    },
];
pack.ships = SHIPS;
const ship = (id: string) => SHIPS.find((x) => x.id === id)!;

const ids = () => customStations.get().map((x) => String(x.id));
const flip = (id: string, on: boolean) => {
    const { add, addOff, remove } = shipChange(pack, ship(id), on, ids());
    proposeStations(on ? { add: [...add, ...addOff] } : { remove });
    disabledStations.set([
        ...disabledStations.get(),
        ...addOff.map((x) => x.id),
    ]);
};
const refsAt = async (name: string) => {
    const all = await loadStations();
    const place = all.find((x) => x.properties.name === name)!;
    return linesAt(await loadLines(all), place).map((x) => x.ref);
};
/** Whether the hiders at a station say yes to a transport. */
const answer = async (name: string, line: string) => {
    const all = await loadStations();
    const place = all.find((x) => x.properties.name === name)!;
    const asked = await askedAbout(all, { type: "same-mode", line });
    return asked!.stops.has(place.properties.id);
};

beforeEach(() => {
    getOverpassData.mockReset();
    cacheFetch.mockImplementation(
        async () =>
            new Response(
                readFileSync("public/areas/lake-constance/lines.json"),
            ),
    );
    polyGeoJSON.set(readyArea(pack) as any);
    hidingRadius.set(1);
    hidingRadiusUnits.set("kilometers");
    mergeDuplicates.set(true);
    const start = readyStations(pack);
    useCustomStations.set(start.useCustomStations);
    includeDefaultStations.set(start.includeDefaultStations);
    customStations.set(start.customStations);
    disabledStations.set(start.disabledStations);
});

describe("ships of an area", () => {
    it("start off, but for those of the ticket", () => {
        const on = SHIPS.filter((x) => isShipOn(pack, x, ids()));
        expect(on.map((x) => x.id)).toEqual(["ferry"]);
        expect(SHIPS.filter((x) => !hasSwitch(pack, x))).toEqual(on);
        expect(readyStations(pack).customStations).toHaveLength(238);
        const own = { ...ship("untersee"), ticket: "included" as const };
        const other = { ...pack, ships: [own] };
        const start = readyStations(other).customStations.map((x) => x.id);
        expect(start).toHaveLength(241);
        expect(isShipOn(other, own, start)).toBe(true);
    });

    it("come and go with their piers", async () => {
        const before = customStations.get();
        flip("rhine", true);
        expect(isShipOn(pack, ship("rhine"), ids())).toBe(true);
        expect(isShipOn(pack, ship("untersee"), ids())).toBe(false);
        const names = (await loadStations()).map((x) => x.properties.name);
        expect(names).toContain("Gaienhofen");
        // Asks for admission or only stops on request: there, but left out
        expect(names).not.toContain("Büsingen");
        const all = (await loadAllStations()).map((x) => x.properties.name);
        expect(all).toContain("Büsingen");
        // Its pier belongs to the station beside it
        expect(names.filter((x) => x?.startsWith("Mannenbach"))).toHaveLength(
            1,
        );
        flip("rhine", false);
        expect(customStations.get()).toEqual(before);
        expect(disabledStations.get()).toEqual(
            readyStations(pack).disabledStations,
        );
    });

    it("share a pier without doubling it or taking it away", () => {
        flip("rhine", true);
        flip("untersee", true);
        expect(new Set(ids()).size).toBe(ids().length);
        flip("rhine", false);
        expect(ids()).toContain(REICHENAU.id);
        expect(ids()).toContain(MANNENBACH.id);
        expect(ids()).not.toContain("node/277747264");
        expect(isShipOn(pack, ship("untersee"), ids())).toBe(true);
        flip("untersee", false);
        expect(ids()).toHaveLength(238);
    });

    it("stay on when the players leave out or remove one pier", () => {
        flip("untersee", true);
        customStations.set(
            customStations.get().filter((x) => x.id !== REICHENAU.id),
        );
        expect(isShipOn(pack, ship("untersee"), ids())).toBe(true);
    });

    it("wait for the other side during a game", () => {
        const clock = { startedAt: 1, hidingMinutes: 180, foundAt: null };
        const records = { "q:game": { value: { ...clock, pauses: [] } } };
        room.set({ id: "r", name: "Ann", state: { records } } as any);
        expect([!!gameClock.get(), isLocked.get()]).toEqual([true, true]);
        const before = customStations.get();
        const { add } = shipChange(pack, ship("catamaran"), true, ids());
        proposeStations({ add });
        expect(customStations.get()).toEqual(before);
        const asked = proposals.get().stationSettings.change.records as any;
        expect(asked.stationSettings.add).toEqual(add);
        expect(add.map((x) => x.name)).toEqual([
            "Konstanz",
            "Friedrichshafen Hafen",
        ]);
        // Back before asking: nothing is left to ask for
        proposeStations({ remove: add.map((x) => x.id) });
        expect(proposals.get().stationSettings).toBeUndefined();
        dropProposals();
        room.set(null);
    });

    it("offer their lines only while they are on", async () => {
        const [catamaran] = ship("catamaran").lines;
        expect(shipLinesOff(pack)).toContain(catamaran);
        expect(await refsAt("Konstanz")).not.toContain(catamaran);
        const count = (await loadStations()).length;
        flip("catamaran", true);
        expect(shipLinesOff(pack)).not.toContain(catamaran);
        expect(await refsAt("Konstanz")).toContain(catamaran);
        expect(await refsAt("Friedrichshafen Hafen")).toContain(catamaran);
        // Both piers are beside a station, so no hiding place is new
        expect(await loadStations()).toHaveLength(count);
        const asked = await askedAbout(await loadStations(), {
            type: "same-line",
            line: `ferry ${catamaran}`,
        });
        expect(asked!.stops).toContain("node/939682216");
        flip("catamaran", false);
        expect(await refsAt("Konstanz")).not.toContain(catamaran);
        expect(getOverpassData).not.toHaveBeenCalled();
    });

    it("make a train station one with a ferry too", async () => {
        expect(await answer("Konstanz", "ferry")).toBe(false);
        flip("catamaran", true);
        expect(await answer("Konstanz", "ferry")).toBe(true);
        expect(await answer("Konstanz", "train")).toBe(true);
        flip("rhine", true);
        expect(await answer("Gaienhofen", "ferry")).toBe(true);
        expect(await answer("Gaienhofen", "bus")).toBe(false);
    });

    it("go with the other ferries when their type is switched", () => {
        const all = typeCount(pack, "Ferry", disabledStations.get()).all;
        flip("rhine", true);
        const off = disabledStations.get();
        // Reichenau, Gaienhofen and Büsingen, which is left out
        expect(typeCount(pack, "Ferry", off, ids())).toEqual({
            all: all + 3,
            on: all + 2,
        });
        const gone = switchType(pack, "Ferry", false, off, ids()).off!;
        expect(gone).toContain(REICHENAU.id);
        expect(isTypeOn(pack, "Ferry", [...off, ...gone], ids())).toBe(false);
        const back = switchType(pack, "Ferry", true, [...off, ...gone], ids());
        expect(back.on!.sort()).toEqual(gone.sort());
    });
});

describe("ferries and funiculars", () => {
    it("are transports of their own at the real stations", async () => {
        const all = await loadStations();
        const modes = transportsAt(all);
        expect(modes).toEqual(["train", "tram", "bus", "ferry", "funicular"]);
        const stops = new Map<string, Set<string>>();
        for (const line of modes) {
            const asked = await askedAbout(all, { type: "same-mode", line });
            stops.set(line, asked!.stops);
        }
        const yes = (name: string) => {
            const place = all.find((x) => x.properties.name === name)!;
            return modes.filter((x) => stops.get(x)!.has(place.properties.id));
        };
        expect(yes("Meersburg (ferry)")).toEqual(["ferry"]);
        expect(yes("Romanshorn")).toEqual(["train", "ferry"]);
        expect(yes("Mühlegg")).toEqual(["funicular"]);
        expect(yes("St. Gallen")).toEqual(["train"]);
    });

    it("have lines with names", async () => {
        expect(await refsAt("Meersburg (ferry)")).toEqual([
            "Ferry Konstanz-Meersburg",
        ]);
        expect(await refsAt("Romanshorn")).toContain(
            "Ferry Friedrichshafen-Romanshorn",
        );
        expect(await refsAt("Mühlegg")).toEqual(["Mühleggbahn"]);
        expect(
            lineText({
                type: "same-line",
                line: "ferry Ferry Konstanz-Meersburg",
            }),
        ).toBe("Ferry Konstanz-Meersburg");
        expect(lineText({ type: "same-mode", line: "ferry" })).toBe("Ferry");
    });

    it("leave out trains nobody can use with the ticket", async () => {
        const refs = (await loadLines(await loadStations())).map((x) => x.ref);
        for (const gone of ["EN 414", "IC 87", "IC 4", "IC1"])
            expect(refs).not.toContain(gone);
        for (const kept of ["EC 98", "RJ", "RJX", "IC5", "IC8", "IC81"])
            expect(refs).toContain(kept);
    });

    it("change nothing in Luxembourg or without a pack", async () => {
        for (const [lng, lat] of [
            [6.13, 49.6],
            [13.4, 52.5],
        ]) {
            const place = (id: string, tags: object, away: number) => ({
                ...turf.point([lng + away, lat]),
                properties: { id, name: id, ...tags },
            });
            const pier = place("node/1", { amenity: "ferry_terminal" }, 0);
            const funicular = place("node/2", { railway: "funicular" }, 0.05);
            const places = [pier, funicular];
            cacheFetch.mockResolvedValue(new Response("", { status: 404 }));
            getOverpassData.mockResolvedValue({ elements: [] });
            expect(transportsAt(places)).toEqual(["train", "tram", "bus"]);
            const at = async (line: string) => [
                ...(await askedAbout(places, { type: "same-mode", line }))!
                    .stops,
            ];
            expect(await at("bus")).toEqual(["node/1"]);
            expect(await at("train")).toEqual(["node/2"]);
            const [query] = getOverpassData.mock.calls.at(-1)!;
            expect(query).toContain(
                `rel(bn.s)[route~"^(bus|tram|train|light_rail|subway)$"]->.r;`,
            );
        }
        for (const other of AREA_PACKS.filter((x) => x !== pack))
            expect(shipLinesOff(other)).toEqual([]);
    });
});

/** The ships as they come with the area, once they are there. */
describe.skipIf(!shipped)("the ships at Lake Constance", () => {
    const lines = JSON.parse(
        readFileSync("public/areas/lake-constance/lines.json", "utf8"),
    );

    it("have their lines, with every stop", () => {
        for (const { id, lines: own, stops } of shipped ?? []) {
            const found = lines.relations.filter((x: any) =>
                own.includes(x[2]),
            );
            const served = new Set(
                found.flatMap((x: any) =>
                    x[4].map((i: number) => `node/${lines.nodes[i][0]}`),
                ),
            );
            expect([id, found.length]).toEqual([id, own.length]);
            expect([...served].sort()).toEqual(stops.map((x) => x.id).sort());
        }
    });

    it("have piers well inside the area, near the stations they join", () => {
        const [area] = readyArea(pack).features as any[];
        const edge = turf.polygonToLine(area) as any;
        for (const { name, lat, lng, at } of (shipped ?? []).flatMap(
            (x) => x.stops,
        )) {
            expect([
                name,
                turf.booleanPointInPolygon([lng, lat], area),
                turf.pointToLineDistance([lng, lat], edge) > 1,
            ]).toEqual([name, true, true]);
            if (!at) continue;
            const station = pack.ready!.stations.find((x) => x.id === at)!;
            expect(
                turf.distance([lng, lat], [station.lng, station.lat]),
            ).toBeLessThan(0.5);
        }
    });

    it("are answered for the whole station, from the pier or the platform", async () => {
        flip("catamaran", true);
        const line = "ferry Catamaran Konstanz-Friedrichshafen";
        const question = questionSchema.parse({
            id: "matching",
            key: 1,
            data: { lat: 47.66, lng: 9.18, type: "same-line", line },
        });
        const asked = await askedAbout(await loadStations(), {
            type: "same-line",
            line,
        });
        for (const { id, at, name, lat, lng } of ship("catamaran").stops) {
            for (const own of [id, at!]) {
                const station = { id: own, name, lat, lng };
                const answer = await determineHiderAnswer(
                    question,
                    { ...INITIAL_HIDER, station },
                    1,
                    "kilometers",
                );
                expect([own, answer]).toMatchObject([
                    own,
                    { answerId: "same" },
                ]);
                // As on the seekers' map
                expect(asked!.stops.has(own)).toBe(true);
            }
        }
    });

    it("can all be on together and off again", async () => {
        pack.ships = shipped;
        const start = readyStations(pack);
        applyStations({
            hidingRadius: 1,
            hidingRadiusUnits: "kilometers",
            zoneOptions: [],
            ...start,
        });
        const switched = shipped!.filter((x) => hasSwitch(pack, x));
        for (const on of [true, false]) {
            for (const x of switched) {
                const { add, addOff, remove } = shipChange(pack, x, on, ids());
                proposeStations(on ? { add: [...add, ...addOff] } : { remove });
                expect(isShipOn(pack, x, ids())).toBe(on);
            }
            const names = (await loadAllStations()).map(
                (x) => x.properties.name,
            );
            expect(new Set(names).size).toBe(names.length);
            const count = (await loadLines(await loadAllStations())).filter(
                (x) => x.mode === "ferry",
            ).length;
            expect(count).toBe(
                (on
                    ? shipped!
                    : shipped!.filter((x) => !hasSwitch(pack, x))
                ).flatMap((x) => x.lines).length,
            );
        }
        expect(customStations.get()).toEqual(start.customStations);
        pack.ships = SHIPS;
    });
});
