import { beforeEach, describe, expect, it, vi } from "vitest";

// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import { focusedQuestion } from "@/lib/appearance";
import { hidingRadius, hidingRadiusUnits, questions } from "@/lib/context";
import { writeRecords } from "@/lib/game/ledger";
import { hider, INITIAL_HIDER, locationHidden } from "@/lib/hider";
import { setStation, startEndgame, stopEndgame } from "@/lib/hiderController";
import {
    offZoneMap,
    setSearchBasis,
    showMyZone,
    startStationSearch,
    stationSearch,
    stopSearch,
    zoneAnswer,
} from "@/lib/searchStation";
import { questionSchema } from "@/maps/schema";

const station = { id: "node/1", name: "Alpha", lat: 49.6, lng: 6.1 };
const radar = (key: number, submittedAt: number, data = {}) =>
    questionSchema.parse({
        id: "radius",
        key,
        data: {
            lat: 49.6,
            lng: 6.1,
            radius: 300,
            unit: "meters",
            answered: true,
            submittedAt,
            ...data,
        },
    });
const viewing = () => !!stationSearch.get()?.hider;
const game = (foundAt: number | null) =>
    writeRecords({
        "q:game": {
            size: "small",
            hidingFrom: Date.now() - 3_600_000,
            hidingMinutes: 30,
            plannedMinutes: 30,
            seekFrom: null,
            foundAt,
            pauses: [],
            team: "",
            hiders: [],
        },
    });

startStationSearch();

beforeEach(() => {
    writeRecords({ "q:game": null });
    locationHidden.set(false);
    hider.set({ ...INITIAL_HIDER, enabled: true, station });
    stationSearch.set(null);
    focusedQuestion.set(null);
    questions.set([]);
    hidingRadius.set(500);
    hidingRadiusUnits.set("meters");
});

describe("the hider's map in the endgame", () => {
    it("goes to the zone and back by itself", () => {
        focusedQuestion.set(3);
        startEndgame();
        expect(viewing()).toBe(true);
        expect(focusedQuestion.get()).toBeNull();
        stopEndgame();
        expect(viewing()).toBe(false);
        startEndgame();
        expect(viewing()).toBe(true);
    });

    it("stays closed once closed by hand, until the next start", () => {
        vi.useFakeTimers();
        startEndgame();
        stopSearch();
        hider.set({ ...hider.get(), endgameInside: { a: 1 } });
        expect(viewing()).toBe(false);
        // Opened by hand it ends with the endgame too
        showMyZone();
        vi.advanceTimersByTime(1000);
        stopEndgame();
        expect(viewing()).toBe(false);
        startEndgame();
        expect(viewing()).toBe(true);
        vi.useRealTimers();
    });

    it("leaves a view opened without an endgame alone", () => {
        showMyZone();
        hider.set({ ...hider.get(), seenAt: { 1: 1 } });
        expect(viewing()).toBe(true);
    });

    it("comes back after a screenshot, unless the endgame is over", () => {
        startEndgame();
        locationHidden.set(true);
        expect(viewing()).toBe(false);
        locationHidden.set(false);
        expect(viewing()).toBe(true);
        locationHidden.set(true);
        stopEndgame();
        locationHidden.set(false);
        expect(viewing()).toBe(false);
    });

    it("ends with the round, the zone and the role", () => {
        game(null);
        startEndgame();
        game(Date.now());
        expect(viewing()).toBe(false);
        game(null);
        expect(viewing()).toBe(true);
        // Without a clock the zone is not fixed
        writeRecords({ "q:game": null });
        setStation(null);
        expect(viewing()).toBe(false);
    });

    it("shows only questions counted from the spot", () => {
        const from = Date.now();
        questions.set([
            // Before the endgame, from outside the zone
            radar(1, from - 60_000, { lng: 6.2 }),
            radar(2, from + 1000),
            radar(3, from + 2000, { answered: false }),
            radar(4, from - 50_000, { answered: false, lng: 6.2 }),
        ]);
        expect([...offZoneMap.get()]).toEqual([]);
        hider.set({
            ...hider.get(),
            endgameSpans: [{ from, to: null, by: "hand" }],
        });
        expect(viewing()).toBe(true);
        expect([...offZoneMap.get()]).toEqual([1, 4]);
        // One to be answered still shows when it is looked at
        focusedQuestion.set(4);
        expect([...offZoneMap.get()]).toEqual([1]);
        // What an answer counted from is no longer a choice
        setSearchBasis(1, "spot");
        expect([...offZoneMap.get()]).toEqual([1]);
        // One answer looked at alone
        zoneAnswer.set(1);
        expect([...offZoneMap.get()]).toEqual([2, 3, 4]);
        stopSearch();
        expect([...offZoneMap.get()]).toEqual([]);
    });
});
