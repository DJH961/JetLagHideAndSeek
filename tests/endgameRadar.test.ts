import * as turf from "@turf/turf";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { loadStations } = vi.hoisted(() => ({ loadStations: vi.fn() }));

// Leaflet itself needs a browser
vi.mock("leaflet", () => ({
    latLngBounds: (points: [number, number][]) => points,
}));
vi.mock("@/maps/stations", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/stations")>()),
    loadStations,
}));

import { answerPreviews, startAnswerPreviews } from "@/lib/answerPreviews";
import { colorblindMode, focusedQuestion } from "@/lib/appearance";
import {
    hidingRadius,
    hidingRadiusUnits,
    mapGeoJSON,
    questions,
} from "@/lib/context";
import { mapOverlays, type OverlayArea } from "@/lib/mapOverlays";
import {
    computeSearch,
    searchState,
    stationSearch,
    zoneAnswers,
} from "@/lib/searchStation";
import { questionSchema } from "@/maps/schema";

const stop = (id: string, lng: number) => ({
    ...turf.point([lng, 49.6]),
    properties: { id, name: "Hamilius" },
});
const WEST = stop("node/1", 6.1);
const EAST = stop("node/2", 6.12);
const mapData = turf.featureCollection([
    turf.bboxPolygon([5.9, 49.4, 6.4, 49.8]),
]) as any;

const question = (id: string, key: number, data: object) =>
    questionSchema.parse({ id, key, data: { answered: false, ...data } });
const radar = (key: number, lng: number, metres: number, data = {}) =>
    question("radius", key, {
        lat: 49.6,
        lng,
        radius: metres,
        unit: "meters",
        ...data,
    });

/** What seekers in the endgame at this station see. */
const drawn = async (
    list: ReturnType<typeof radar>[],
    stopId: string | null = "node/1",
) => {
    questions.set(list);
    const found = (await computeSearch(
        {
            stationId: "node/1",
            stopId,
            basis: {},
            fallback: null,
            check: true,
            questions: list,
            radius: 500,
            unit: "meters",
            mapData,
        },
        new AbortController().signal,
    ))!;
    stationSearch.set({ stationId: "node/1", stopId, basis: {}, hider: false });
    searchState.set({ state: "ready", ...found });
    const key = list.at(-1)!.key;
    await vi.waitFor(
        () => {
            const preview = answerPreviews.get()[key];
            expect(preview).toMatchObject({ state: "ready" });
            expect((preview as { updating?: boolean }).updating).toBeFalsy();
        },
        { timeout: 20_000 },
    );
    const areas = (mapOverlays.get().answers ?? []).filter(
        (x): x is OverlayArea =>
            x.type === "area" && x.id.startsWith(`${key}:`),
    );
    return { found, areas };
};

/** Just as outside of the endgame. */
const expectClear = (areas: OverlayArea[]) => {
    for (const area of areas) {
        expect([0.2, 0.08]).toContain(area.fillOpacity);
        expect(area.strong).toBe(false);
        expect(area.label).toBeTruthy();
    }
};

describe("a radar in the endgame", () => {
    let stopPreviews: () => void;

    beforeEach(() => {
        loadStations.mockResolvedValue([{ ...WEST, stops: [WEST, EAST] }]);
        focusedQuestion.set(null);
        colorblindMode.set(false);
        hidingRadius.set(500);
        hidingRadiusUnits.set("meters");
        mapGeoJSON.set(mapData);
        stopPreviews = startAnswerPreviews();
    });

    afterEach(() => {
        stopPreviews();
        stationSearch.set(null);
        searchState.set(null);
        questions.set([]);
    });

    it.each([
        ["inside the zone", 6.103, 300, "node/1"],
        ["outside the zone", 6.09, 700, "node/1"],
        ["with no stop picked", 6.11, 700, null],
        ["outside, with no stop picked", 6.085, 1000, null],
    ])("draws both sides clearly: pin %s", async (_, lng, metres, stopId) => {
        const { found, areas } = await drawn([radar(1, lng, metres)], stopId);
        expect(areas.map((x) => x.label)).toEqual(["Inside", "Outside"]);
        expectClear(areas);
        expect(areas[0].fill).not.toBe(areas[1].fill);
        // Together they are the whole zone
        const sum = areas.reduce((a, x) => a + turf.area(x.area), 0);
        expect(sum / turf.area(found.zone)).toBeCloseTo(1, 2);
    });

    it("says so when it misses or holds the whole zone", async () => {
        const missed = await drawn([radar(1, 6.2, 500)]);
        expect(missed.areas.map((x) => x.label)).toEqual([
            "Outside: the whole zone",
        ]);
        expectClear(missed.areas);
        const held = await drawn([radar(2, 6.1, 5000)]);
        expect(held.areas.map((x) => x.label)).toEqual([
            "Inside: the whole zone",
        ]);
        expectClear(held.areas);
    });

    it("is not dimmed by an answered question in focus", async () => {
        focusedQuestion.set(1);
        const { areas } = await drawn([
            radar(1, 6.103, 300, { answered: true, within: false }),
            radar(2, 6.097, 300),
        ]);
        expect(areas).toHaveLength(2);
        expectClear(areas);
    });

    it("has patterns for the colourblind", async () => {
        colorblindMode.set(true);
        const { areas } = await drawn([radar(1, 6.09, 700)]);
        expectClear(areas);
        expect(areas.every((x) => x.pattern)).toBe(true);
        expect(areas[0].pattern).not.toBe(areas[1].pattern);
    });

    it("draws both sides of a thermometer", async () => {
        const { areas } = await drawn([
            question("thermometer", 1, {
                latA: 49.6,
                lngA: 6.09,
                latB: 49.6,
                lngB: 6.108,
            }),
        ]);
        const sides = areas.filter((x) => x.label);
        expect(sides).toHaveLength(2);
        for (const side of sides) {
            expect(side.fillOpacity).toBe(0.2);
        }
        expect(sides.map((x) => x.label)).toEqual(["Warmer", "Colder"]);
    });

    it("leaves the ordinary map as light as it was", async () => {
        questions.set([radar(1, 6.1, 1000)]);
        await vi.waitFor(
            () => expect(mapOverlays.get().answers).toHaveLength(2),
            { timeout: 20_000 },
        );
        const areas = mapOverlays.get().answers as OverlayArea[];
        expect(areas.map((x) => x.fillOpacity)).toEqual([0.2, 0.08]);
        expect(areas.some((x) => x.strong)).toBe(false);
    });

    it("keeps the note that it counts from the station", async () => {
        const { found } = await drawn([radar(1, 6.09, 700)]);
        const answers = await zoneAnswers(
            radar(1, 6.09, 700),
            found,
            { basis: "station", radius: 500, unit: "meters", mapData },
            new AbortController().signal,
        );
        expect(answers.every((x) => x.fits !== undefined)).toBe(true);
        expect(answers.every((x) => x.squareMetres === undefined)).toBe(true);
    });
});
