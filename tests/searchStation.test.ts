import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadStations } = vi.hoisted(() => ({ loadStations: vi.fn() }));

vi.mock("@/maps/stations", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/stations")>()),
    loadStations,
}));

import { questions } from "@/lib/context";
import { hider, type HiderState, INITIAL_HIDER } from "@/lib/hider";
import {
    computeSearch,
    hiderSpecOf,
    isHiderEndgame,
    mineState,
    type SearchInput,
    startSearch,
    startStationSearch,
    stationSearch,
    stopSearch,
    zoneDifferences,
    type ZoneSpec,
} from "@/lib/searchStation";
import { questionHash } from "@/maps/hiderAnswer";
import { questionSchema } from "@/maps/schema";

const stop = (id: string, lng: number) => ({
    ...turf.point([lng, 49.6]),
    properties: { id, name: "Hamilius" },
});
const WEST = stop("node/1", 6.1);
const EAST = stop("node/2", 6.12);

const radar = (
    key: number,
    lng: number,
    radius: number,
    within: boolean,
    data: object = {},
) =>
    questionSchema.parse({
        id: "radius",
        key,
        data: {
            lat: 49.6,
            lng,
            radius,
            unit: "kilometers",
            within,
            answered: true,
            ...data,
        },
    });

const mapData = turf.featureCollection([
    turf.bboxPolygon([5.9, 49.4, 6.4, 49.8]),
]) as any;

const input = (patch: Partial<SearchInput> = {}): SearchInput => ({
    stationId: "node/1",
    stopId: null,
    basis: {},
    fallback: null,
    check: true,
    questions: [],
    radius: 500,
    unit: "meters",
    mapData,
    ...patch,
});

const search = async (patch: Partial<SearchInput> = {}) =>
    (await computeSearch(input(patch), new AbortController().signal))!;

const inside = (area: any, lng: number, lat = 49.6) =>
    turf.booleanPointInPolygon([lng, lat], area);

beforeEach(() => {
    loadStations.mockResolvedValue([{ ...WEST, stops: [WEST, EAST] }]);
    questions.set([]);
});

describe("searching a station", () => {
    it("joins all locations, or takes the one picked", async () => {
        const all = await search();
        expect(all.stop).toBeNull();
        expect(inside(all.zone, 6.1) && inside(all.zone, 6.12)).toBe(true);

        const one = await search({ stopId: "node/2" });
        expect(one.stop?.id).toBe("node/2");
        expect(inside(one.zone, 6.12)).toBe(true);
        expect(inside(one.zone, 6.1)).toBe(false);
    });

    it("keeps the zone whole for an answer from the station", async () => {
        // The edge of the radar runs through the western zone
        const q = radar(1, 6.05, 3.615, true);
        const found = await search({ questions: [q], stopId: "node/1" });
        expect(found.rows[0].basis).toBe("station");
        expect(turf.area(found.remaining)).toBeCloseTo(turf.area(found.zone));
    });

    it("cuts the zone for an answer from the spot, and switches", async () => {
        const q = radar(1, 6.05, 3.615, true);
        const found = await search({
            questions: [q],
            stopId: "node/1",
            basis: { 1: "spot" },
        });
        expect(found.rows[0].basis).toBe("spot");
        expect(turf.area(found.remaining)).toBeLessThan(
            turf.area(found.zone) * 0.8,
        );
        const back = await search({
            questions: [q],
            stopId: "node/1",
            basis: { 1: "station" },
        });
        expect(turf.area(back.remaining)).toBeCloseTo(turf.area(back.zone));
    });

    it("counts from the spot when asked inside the zone", async () => {
        const found = await search({ questions: [radar(1, 6.121, 1, true)] });
        expect(found.rows[0].basis).toBe("spot");
    });

    it("uses the end point of a thermometer", async () => {
        const thermometer = (latA: number, lngA: number, lngB: number) =>
            questionSchema.parse({
                id: "thermometer",
                key: 1,
                data: {
                    latA,
                    lngA,
                    latB: 49.6,
                    lngB,
                    warmer: true,
                    answered: true,
                },
            });
        const ending = await search({
            questions: [thermometer(49.6, 6.2, 6.1)],
        });
        expect(ending.rows[0].basis).toBe("spot");
        const starting = await search({
            questions: [thermometer(49.6, 6.1, 6.2)],
        });
        expect(starting.rows[0].basis).toBe("station");
    });

    it("says which question contradicts the station", async () => {
        const found = await search({
            questions: [radar(1, 6.11, 5, true), radar(2, 6.3, 1, true)],
        });
        expect(found.problems).toEqual(["Question 2 rules this station out."]);
        expect(found.rows[1].problem).toBe(true);
        expect(turf.area(found.remaining)).toBeCloseTo(turf.area(found.zone));
    });

    it("needs one location which fits every station answer", async () => {
        const found = await search({
            questions: [radar(1, 6.09, 1.2, true), radar(2, 6.13, 1.2, true)],
        });
        expect(found.problems).toEqual([
            "Question 2 rules out every location which fits the earlier answers.",
        ]);
    });

    it("keeps the zone when spot answers leave nothing", async () => {
        const found = await search({
            questions: [radar(1, 6.3, 1, true)],
            basis: { 1: "spot" },
        });
        expect(found.problems).toEqual([
            "Question 1 leaves nothing of this zone.",
        ]);
        expect(found.remaining).toBe(found.zone);
    });

    it("ignores hidden and unanswered questions", async () => {
        const found = await search({
            questions: [
                radar(1, 6.3, 1, true, { answered: false }),
                radar(2, 6.3, 1, true, { hidden: true }),
            ],
        });
        expect(found.rows).toEqual([]);
        expect(found.problems).toEqual([]);
    });

    it("is null when the station left the game", async () => {
        const result = await computeSearch(
            input({ stationId: "node/9" }),
            new AbortController().signal,
        );
        expect(result).toBeNull();
    });
});

describe("the hider's own zone", () => {
    const q = radar(1, 6.101, 1, true);
    const state: HiderState = {
        ...INITIAL_HIDER,
        enabled: true,
        station: { id: "node/1", name: "Hamilius", lat: 49.6, lng: 6.1 },
    };
    const sent: HiderState = {
        ...state,
        sent: {
            1: {
                answerId: "yes",
                label: "Inside",
                basis: "station",
                at: 0,
                questionHash: questionHash(q),
            },
        },
    };
    const own = (fallback: HiderState, basis = {}) =>
        search({
            questions: [q],
            stopId: "node/1",
            stop: state.station,
            fallback,
            basis,
            check: false,
        });

    it("takes what was sent over the automatic rule", async () => {
        expect((await own(state)).rows[0].basis).toBe("spot");
        expect((await own(sent)).rows[0].basis).toBe("station");
        expect(isHiderEndgame(state, [q], 500, "meters", 0)).toBe(true);
        expect(isHiderEndgame(sent, [q], 500, "meters", 0)).toBe(false);
    });

    it("shares what was really used and changes nothing", async () => {
        questions.set([q]);
        const before = JSON.stringify(questions.get());
        const found = await own(sent, { 1: "spot" });
        expect(found.rows[0].basis).toBe("spot");
        expect(hiderSpecOf(found, [q], sent, 500, "meters").basis).toEqual({
            1: "station",
        });
        expect(found.stop?.id).toBe("node/1");
        expect(JSON.stringify(questions.get())).toBe(before);
    });
});

describe("comparing two maps", () => {
    const spec: ZoneSpec = {
        station: { id: "a", name: "Alpha" },
        stop: null,
        basis: { 1: "station", 2: "spot" },
    };
    const at = { id: "s", lat: 0, lng: 0 };

    it("finds no difference in the same map", () => {
        expect(zoneDifferences(spec, structuredClone(spec))).toEqual([]);
    });

    it("lists station, location, basis and unknown questions", () => {
        expect(
            zoneDifferences(spec, {
                ...spec,
                station: { id: "b", name: "Beta" },
            }),
        ).toEqual([{ type: "station", mine: "Alpha", theirs: "Beta" }]);
        expect(zoneDifferences(spec, { ...spec, stop: at })).toEqual([
            { type: "stop", mine: null, theirs: at },
        ]);
        expect(
            zoneDifferences(spec, {
                ...spec,
                basis: { 1: "spot", 3: "spot" },
            }),
        ).toEqual([
            { type: "basis", key: 1, mine: "station", theirs: "spot" },
            { type: "only-mine", key: 2 },
            { type: "only-theirs", key: 3 },
        ]);
    });
});

describe("leaving the mode", () => {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

    it("ends on stop and when the user becomes a hider", async () => {
        startStationSearch();
        hider.set(INITIAL_HIDER);
        startSearch("node/1");
        await settle();
        expect(mineState.get()?.state).toBe("ready");
        stopSearch();
        expect(mineState.get()).toBeNull();

        startSearch("node/1");
        hider.set({ ...INITIAL_HIDER, enabled: true });
        expect(stationSearch.get()).toBeNull();
        hider.set(INITIAL_HIDER);
    });
});
