import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import { questions } from "@/lib/context";
import { deckDraft, play, playAfter, playNow } from "@/lib/game/curses";
import { curseNext, curses, records, writeRecords } from "@/lib/game/ledger";
import {
    clueOf,
    isFarther,
    mapCuts,
    saveTrip,
    TRAVEL_AGENT,
    tripClues,
    tripCurses,
} from "@/lib/game/trips";
import { rulingOutQuestions } from "@/lib/hiderController";
import { againstText, computeSearch } from "@/lib/searchStation";
import { computeQuestionArea, type MapArea } from "@/maps/engine";

const map = turf.featureCollection([
    turf.bboxPolygon([6, 49.5, 6.4, 49.7]),
]) as MapArea;
/** The seekers in the west, the place in the east. */
const from = { lat: 49.6, lng: 6.1 };
const to = { lat: 49.6, lng: 6.3, name: "Zoo" };
const west = { lat: 49.6, lng: 6.05 };
const east = { lat: 49.6, lng: 6.35 };
const holds = (area: any, { lat, lng }: typeof from) =>
    turf.booleanPointInPolygon([lng, lat], area);
const draft = {
    card: TRAVEL_AGENT,
    name: "Mediocre Travel Agent",
    task: "",
    minutes: null,
    blocks: true,
};

beforeEach(() => {
    writeRecords(
        Object.fromEntries(Object.keys(records.get()).map((k) => [k, null])),
    );
    questions.set([]);
});

describe("the place of a Mediocre Travel Agent", () => {
    it("leaves the seekers' side of the middle", async () => {
        const area = await computeQuestionArea(clueOf({ to, from })!, map);
        expect(holds(area, west)).toBe(true);
        expect(holds(area, { lat: 49.6, lng: 6.19 })).toBe(true);
        expect(holds(area, { lat: 49.6, lng: 6.21 })).toBe(false);
        expect(holds(area, east)).toBe(false);
        expect(isFarther(west, { to, from })).toBe(true);
        expect(isFarther(east, { to, from })).toBe(false);
    });

    it("says nothing until both places are known, and apart", () => {
        expect(clueOf({ to })).toBeNull();
        expect(clueOf({ to, from: to })).toBeNull();
    });

    it("counts as soon as the hiders play it", () => {
        const id = play({ ...draft, trip: { to, from } });
        expect(tripClues.get()).toHaveLength(1);
        expect(mapCuts.get()).toHaveLength(1);
        expect(questions.get()).toHaveLength(0);
        // Lifting it changes nothing on the map
        const before = tripClues.get();
        const [curse] = curses.get();
        writeRecords({ [`q:curse-${id}`]: { ...curse, liftedAt: 1 } });
        expect(tripClues.get()).toBe(before);
    });

    it("can wait for an answer; the seekers then say where they were", () => {
        playAfter({ ...draft, trip: { to } }, 1);
        playNow(curseNext.get()!);
        const [curse] = tripCurses.get();
        expect(curse.trip).toEqual({ to });
        expect(tripClues.get()).toHaveLength(0);
        saveTrip(curse.id, { to, from });
        expect(tripClues.get()).toHaveLength(1);
    });

    it("can be added to a curse of an older version, long lifted", () => {
        const old = {
            id: "old",
            card: TRAVEL_AGENT,
            name: "Mediocre Travel Agent",
            task: "Visit",
            at: 1000,
            until: null,
            blocks: true,
            liftedAt: 2000,
        };
        writeRecords({ "q:curse-old": old });
        expect(tripCurses.get()).toHaveLength(1);
        expect(tripClues.get()).toHaveLength(0);
        saveTrip("old", { to, from });
        expect(records.get()["q:curse-old"]).toEqual({
            ...old,
            trip: { to, from },
        });
        expect(tripClues.get()[0].data).toMatchObject({ submittedAt: 1000 });
        saveTrip("old", null);
        expect(records.get()["q:curse-old"]).toEqual(old);
        expect(tripClues.get()).toHaveLength(0);
    });

    it("can be added when the curse never was in the app", () => {
        saveTrip(null, { to, from });
        const [curse] = curses.get();
        expect(curse.liftedAt).toBeDefined();
        expect(curse.blocks).toBe(false);
        expect(tripClues.get()).toHaveLength(1);
        // Nobody is told of a curse
        expect(Date.now() - curse.at).toBeGreaterThan(15 * 60_000);
    });

    it("works for a numbered card, and one of one's own", () => {
        const card = { number: "7", name: "Mediocre Travel Agent", task: "" };
        expect(deckDraft(card as any, "small").card).toBeUndefined();
        play({ ...draft, card: undefined, trip: { to, from } });
        expect(tripClues.get()).toHaveLength(1);
    });

    it("is named, not numbered, where it rules out the hider", () => {
        const list = [clueOf({ to, from }, "a")!];
        expect(rulingOutQuestions(east, list, 500, "meters")).toEqual([
            "the travel agent's place",
        ]);
        expect(rulingOutQuestions(west, list, 500, "meters")).toEqual([]);
        expect(againstText([0])).toBe(
            "The travel agent's place speaks against it",
        );
        expect(againstText([0, 3])).toBe(
            "Question 3 and the travel agent's place speak against it",
        );
    });

    it("cuts the zone of the endgame", async () => {
        const middle = { id: "node/1", name: "Mid", lat: 49.6, lng: 6.2 };
        const found = await computeSearch(
            {
                stationId: middle.id,
                stopId: middle.id,
                stop: middle,
                name: middle.name,
                basis: { [clueOf({ to, from }, "a")!.key]: "spot" },
                fallback: null,
                check: false,
                questions: [clueOf({ to, from }, "a")!],
                radius: 500,
                unit: "meters",
                mapData: map,
            },
            new AbortController().signal,
        );
        expect(found!.rows).toMatchObject([
            { number: 0, text: "Travel agent: nearer to the seekers" },
        ]);
        const left = turf.area(found!.remaining) / turf.area(found!.zone);
        expect(left).toBeCloseTo(0.5, 1);
    });
});
