import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadStations } = vi.hoisted(() => ({ loadStations: vi.fn() }));

// Leaflet itself needs a browser
vi.mock("leaflet", () => ({
    latLngBounds: (points: [number, number][]) => points,
}));
vi.mock("@/maps/stations", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/stations")>()),
    loadStations,
}));

import { linesInView, switched } from "@/components/map/lineOverlay";
import { questions } from "@/lib/context";
import { hider, type HiderState, INITIAL_HIDER } from "@/lib/hider";
import {
    againstText,
    areaText,
    checkStation,
    computeSearch,
    endSearch,
    isHiderEndgame,
    parseEndgame,
    previewBasis,
    type SearchInput,
    searchState,
    setSearchBasis,
    startSearch,
    startStationSearch,
    stationSearch,
    stopSearch,
    suggestEndgame,
    zoneAnswers,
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

    it("speaks of no contradiction if a spot could explain it", async () => {
        // Neither location fits both as the station, a spot in the zone does
        const found = await search({
            questions: [radar(1, 6.09, 1.2, true), radar(2, 6.13, 1.2, true)],
        });
        expect(found.problems).toEqual([]);
        // Asked from inside, yet given from the station before the endgame
        const early = await search({
            stopId: "node/1",
            questions: [radar(1, 6.1, 0.01, false)],
        });
        expect(early.problems).toEqual([]);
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
        expect((await own(state)).rows[0].basis).toBe("station");
        const on: HiderState = {
            ...state,
            endgameSpans: [{ from: 1, to: null, by: "auto" }],
        };
        expect((await own(on)).rows[0].basis).toBe("spot");
        expect((await own(sent)).rows[0].basis).toBe("station");
        expect(isHiderEndgame(state, [q], 500, "meters", 0)).toBe(false);
        expect(isHiderEndgame(on, [q], 500, "meters", 0)).toBe(true);
        expect(isHiderEndgame(sent, [q], 500, "meters", 0)).toBe(false);
    });

    it("counts as picked on the map and changes nothing", async () => {
        questions.set([q]);
        const before = JSON.stringify(questions.get());
        const found = await own(sent, { 1: "spot" });
        expect(found.rows[0].basis).toBe("spot");
        expect(found.stop?.id).toBe("node/1");
        expect(JSON.stringify(questions.get())).toBe(before);
    });
});

describe("previews in the endgame", () => {
    const signal = new AbortController().signal;
    const draft = (lng: number, km: number) =>
        radar(2, lng, km, true, { answered: false });
    const preview = async (question: any, basis: "spot" | "station") => {
        const found = await search({ stopId: "node/1" });
        const answers = await zoneAnswers(
            question,
            found,
            { basis, radius: 500, unit: "meters", mapData },
            signal,
        );
        return { found, answers };
    };

    it("cuts what is left of the zone into the two answers", async () => {
        const question = draft(6.103, 0.3);
        const { found, answers } = await preview(question, "spot");
        expect(answers.map((x) => x.id)).toEqual(["yes", "no"]);
        const [yes, no] = answers.map((x) => x.squareMetres!);
        expect(yes).toBeGreaterThan(0);
        expect(no).toBeGreaterThan(0);
        const left = turf.area(found.remaining);
        expect((yes + no) / left).toBeCloseTo(1, 3);
    });

    it("starts from what earlier answers left", async () => {
        const found = await search({
            stopId: "node/1",
            questions: [radar(1, 6.103, 0.3, true)],
        });
        const answers = await zoneAnswers(
            draft(6.097, 0.3),
            found,
            { basis: "spot", radius: 500, unit: "meters", mapData },
            signal,
        );
        const sum = answers.reduce((a, x) => a + x.squareMetres!, 0);
        expect(sum / turf.area(found.remaining)).toBeCloseTo(1, 2);
        expect(sum).toBeLessThan(turf.area(found.zone) * 0.8);
    });

    it("only rules the station in or out from the station", async () => {
        const { answers } = await preview(draft(6.05, 1), "station");
        // The ground is only there to be looked at
        expect(answers.map((x) => [x.fits, !!x.area, x.squareMetres])).toEqual([
            [false, false, undefined],
            [true, true, undefined],
        ]);
    });

    it("counts from the spot when asked inside the zone", async () => {
        const { found } = await preview(draft(6.1, 1), "spot");
        const basis = (lng: number, chosen = {}) =>
            previewBasis(draft(lng, 1), found.place, chosen, 500, "meters");
        expect(basis(6.101)).toBe("spot");
        expect(basis(6.3)).toBe("station");
        expect(basis(6.3, { 2: "spot" })).toBe("spot");
    });
});

describe("offering the endgame", () => {
    const base = {
        current: null,
        shared: null,
        selected: "",
        stations: [{ ...WEST }, stop("node/3", 6.3)],
        me: null,
        radius: 500,
        unit: "meters" as const,
        dismissed: [] as string[],
    };

    it("offers nothing without a reason", () => {
        expect(suggestEndgame(base)).toBeNull();
        expect(suggestEndgame({ ...base, me: { lat: 0, lng: 0 } })).toBeNull();
    });

    it("offers the tapped, the near and the last station", () => {
        expect(suggestEndgame({ ...base, selected: "node/3" })?.kind).toBe(
            "selected",
        );
        const near = { ...base, me: { lat: 49.6, lng: 6.101 } };
        expect(suggestEndgame(near)).toMatchObject({
            kind: "near",
            id: "node/1",
        });
        expect(
            suggestEndgame({ ...near, dismissed: ["near:node/1"] }),
        ).toBeNull();
        expect(suggestEndgame({ ...base, stations: [{ ...WEST }] })?.kind).toBe(
            "last",
        );
        expect(suggestEndgame({ ...near, current: "node/3" })).toBeNull();
    });

    it("offers to join another seeker, not to switch", () => {
        const shared = parseEndgame({ id: "node/1", by: "Ann", at: 5 });
        expect(suggestEndgame({ ...base, shared })).toMatchObject({
            kind: "join",
            by: "Ann",
        });
        expect(
            suggestEndgame({ ...base, shared, current: "node/1" }),
        ).toBeNull();
        expect(parseEndgame({ by: "Ann" })).toBeNull();
    });

    it("words small areas", () => {
        expect(areaText(268_000)).toBe("0.27 km²");
        expect(areaText(900)).toBe("<0.01 km²");
        expect(areaText(0)).toBe("0.00 km²");
    });
});

describe("lines on the map", () => {
    it("switches lines on and off", () => {
        expect(switched(["a", "b"], ["b", "c"], true)).toEqual(["a", "b", "c"]);
        expect(switched(["a", "b"], ["b"], false)).toEqual(["a"]);
    });

    it("draws only chosen lines which reach into the view", () => {
        const line = (id: string, stop: string) =>
            ({ id, stops: new Set([stop]) }) as any;
        const position = new Map<string, [number, number]>([
            ["near", [1, 1]],
            ["far", [9, 9]],
        ]);
        const view = {
            intersects: (points: any) => points[0][0] < 5,
        } as any;
        const lines = [line("a", "near"), line("b", "far"), line("c", "near")];
        expect(
            linesInView(lines, ["a", "b"], position, view).map((x) => x.id),
        ).toEqual(["a"]);
    });
});

describe("checking the seekers' guess", () => {
    it("names the questions which speak against it", async () => {
        const fits = await search({ questions: [radar(1, 6.101, 1, true)] });
        expect(checkStation(fits)).toEqual({ fits: true, against: [] });
        const not = await search({ questions: [radar(1, 6.3, 1, true)] });
        expect(checkStation(not)).toEqual({ fits: false, against: [1] });
        expect(againstText([1, 3])).toBe("Questions 1, 3 speak against it");
    });
});

describe("the edge of the map", () => {
    const small = turf.featureCollection([
        turf.bboxPolygon([6.1, 49.4, 6.4, 49.8]),
    ]) as any;

    it("counts a zone only on the map, unless the rule says so", async () => {
        const at = { stopId: "node/1", mapData: small };
        const inner = await search(at);
        const whole = await search({ ...at, edge: "zone" });
        expect(inside(inner.zone, 6.097)).toBe(false);
        expect(inside(whole.zone, 6.097)).toBe(true);
        expect(turf.area(inner.zone) / turf.area(whole.zone)).toBeCloseTo(
            0.5,
            1,
        );
    });

    it("answers reach off the map with the full zone", async () => {
        const found = await search({
            stopId: "node/1",
            mapData: small,
            edge: "zone",
            basis: { 1: "spot" },
            questions: [radar(1, 6.095, 0.3, true)],
        });
        expect(inside(found.remaining, 6.097)).toBe(true);
    });
});

describe("going back", () => {
    it("loses nothing of the choices at a station", () => {
        hider.set(INITIAL_HIDER);
        startSearch("node/1");
        setSearchBasis(1, "spot");
        endSearch();
        expect(stationSearch.get()).toBeNull();
        startSearch("node/1");
        expect(stationSearch.get()?.basis).toEqual({ 1: "spot" });
        stopSearch();
    });
});

describe("leaving the mode", () => {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

    it("ends on stop and when the user becomes a hider", async () => {
        startStationSearch();
        hider.set(INITIAL_HIDER);
        startSearch("node/1");
        await settle();
        expect(searchState.get()?.state).toBe("ready");
        stopSearch();
        expect(searchState.get()).toBeNull();

        startSearch("node/1");
        hider.set({ ...INITIAL_HIDER, enabled: true });
        expect(stationSearch.get()).toBeNull();
        hider.set(INITIAL_HIDER);
    });
});
