import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it } from "vitest";

import { ruleSections } from "@/components/rulebook/sections";
import { edition } from "@/lib/edition";
import { catalog, isOut } from "@/lib/game/catalog";
import { bannedBy, cardEffect, isSpent } from "@/lib/game/curseEffects";
import { CURSES, draftOf } from "@/lib/game/curses";
import { answerProblem, SPECS } from "@/lib/game/curseSpecs";
import { usedUp } from "@/lib/game/expert";
import { setupNow } from "@/lib/game/flow";
import { HAND_LIMIT, realHandLimit } from "@/lib/game/hand";
import {
    asks,
    curses,
    houseRules,
    replies,
    rollFortuna,
    writeRecords,
} from "@/lib/game/ledger";
import { curseChoice } from "@/lib/game/localCurses";
import { type Ask, cardsFor, DEFAULT_RULES } from "@/lib/game/model";
import { EXPERT_PHOTOS, photosInPlay } from "@/lib/game/photoRules";
import { openSpots } from "@/lib/game/photoSpotMap";
import {
    drawSpot,
    drawSpotFor,
    randomSpots,
    spotPlace,
    windName,
} from "@/lib/game/randomSpot";
import {
    pickQuestions,
    presetOf,
    SWITCHES,
    withPreset,
} from "@/lib/game/ruleChoices";
import {
    askTypes,
    degreeStep,
    freeDistance,
    offeredDistances,
    subjectOf,
} from "@/lib/game/rules";
import { rulesSchema } from "@/lib/game/ruleSets";
import { hider, INITIAL_HIDER, locationHidden } from "@/lib/hider";
import { degreeBand } from "@/maps/questions/matching";

const EXPERT = withPreset(DEFAULT_RULES, "expert");
const WEATHER = pickQuestions(
    ["temperature", "humidity", "wind", "rain", "air"].map(
        (x) => `weather:${x}`,
    ),
    true,
    {},
);
const pickSingle = (subject: string, on: boolean, rules: object) =>
    pickQuestions([subject], on, rules);
const AT = 1_000_000;

const put = (records: Record<string, unknown>) => writeRecords(records);
const ask = (key: number, type: string, subject: string, at = AT + key) =>
    put({
        [`q:ask-${key}`]: { key, type, subject, label: subject, at, by: "s" },
    });
const reply = (key: number, more: object = {}) =>
    put({
        [`q:reply-${key}`]: {
            key,
            outcome: "answered",
            at: AT + key + 1,
            revealAt: AT + key + 1,
            ...more,
        },
    });
const curse = (card: string, more: object = {}) =>
    put({
        [`q:curse-${card}`]: {
            ...draftOf(CURSES.find((c) => c.id === card)!, "large"),
            id: card,
            at: AT,
            ...more,
        },
    });
const askOf = (key: number) => asks.get().find((a) => a.key === key)!;
const cards = (key: number) =>
    cardsFor(
        askOf(key),
        replies.get().find((r) => r.key === key),
        null,
        AT + 100,
        houseRules.get(),
        cardEffect(askOf(key)),
    );

beforeEach(() => {
    for (const a of asks.get()) put({ [`q:ask-${a.key}`]: null });
    for (const r of replies.get()) put({ [`q:reply-${r.key}`]: null });
    for (const c of curses.get()) put({ [`q:curse-${c.id}`]: null });
    edition.set("metric");
    put({ "q:rules": EXPERT, "q:size": "large" });
});

describe("what changes", () => {
    it("has its own categories, distances and photos", () => {
        expect(askTypes("large", EXPERT)).not.toContain("measuring");
        expect(askTypes("large", EXPERT)).not.toContain("tentacles");
        expect(askTypes("large", DEFAULT_RULES)).not.toContain("weather");
        const list = offeredDistances("radius", "metric", "large", EXPERT);
        expect(list.map((d) => d.value)).toEqual([500, 10, 15, 40, 80]);
        expect(freeDistance("radius", EXPERT)).toBe(false);
        expect(freeDistance("radius", { ...EXPERT, freeRadar: true })).toBe(
            true,
        );
        expect(freeDistance("radius", DEFAULT_RULES)).toBe(true);
        const photos = photosInPlay("large", undefined, true);
        expect(photos).toHaveLength(EXPERT_PHOTOS.length);
        expect(new Set(photos.map((x) => x.id)).size).toBe(20);
    });

    it("lists its questions, each with one subject", () => {
        const book = catalog("metric", "small", undefined, undefined, EXPERT);
        const subjects = book.map((x) => x.subject);
        expect(new Set(subjects).size).toBe(subjects.length);
        expect(subjects.filter((x) => x.startsWith("weather:"))).toHaveLength(
            5,
        );
        expect(subjects).toContain("matching:degree-lat");
        const normal = catalog("metric", "small").map((x) => x.subject);
        expect(normal).not.toContain("matching:degree-lat");
        expect(normal.some((x) => x.startsWith("weather:"))).toBe(false);
    });

    it("leaves the setup text of other games as it was", () => {
        const text = (rules: object) => {
            put({ "q:rules": rules });
            return JSON.stringify(setupNow.get());
        };
        expect(text(DEFAULT_RULES)).not.toMatch(/expert/i);
        expect(text(withPreset(EXPERT, "common"))).toBe(text(DEFAULT_RULES));
        expect(text(EXPERT)).not.toBe(text(DEFAULT_RULES));
    });

    it("explains itself in the rulebook", () => {
        const ids = (on: boolean) =>
            ruleSections("metric", on ? EXPERT : DEFAULT_RULES).map(
                (s) => s.id,
            );
        expect(ids(true)).toContain("house");
        expect(ids(true)).not.toContain("tentacles");
        expect(ids(true)).not.toContain("measuring");
        expect(ids(false)).toContain("tentacles");
    });
});

describe("cards", () => {
    it("gives more for a no", () => {
        ask(1, "radius", "radius:500m");
        ask(2, "radius", "radius:10km");
        ask(3, "thermometer", "thermometer:40km");
        ask(4, "matching", "matching:airport");
        ask(5, "weather", "weather:wind");
        reply(1, { patch: { within: true } });
        reply(2, { patch: { within: false } });
        reply(3, { patch: { warmer: false } });
        reply(4, { patch: { same: false } });
        reply(5, { patch: { higher: false } });
        expect(cards(1)).toMatchObject({ draw: 2, keep: 1 });
        for (const key of [2, 3, 4]) {
            expect(cards(key)).toMatchObject({ draw: 4, keep: 2 });
        }
        expect(cards(5)).toMatchObject({ draw: 2, keep: 1 });
    });

    it("stays with the usual numbers in a normal game", () => {
        put({ "q:rules": DEFAULT_RULES });
        ask(1, "matching", "matching:airport");
        reply(1, { patch: { same: false } });
        expect(cards(1)).toMatchObject({ draw: 3, keep: 1 });
    });
});

describe("no question twice", () => {
    const book = ["weather:a", "weather:b"];
    const asked = (...subjects: string[]) =>
        subjects.map((subject, key) => ({
            key,
            type: "weather",
            subject,
        })) as Ask[];

    it("starts afresh once all were asked", () => {
        const used = (...s: string[]) => [
            ...usedUp("weather", asked(...s), [], book),
        ];
        expect(used("weather:a")).toEqual(["weather:a"]);
        expect(used("weather:a", "weather:b")).toEqual([]);
        expect(used("weather:a", "weather:b", "weather:b")).toEqual([
            "weather:b",
        ]);
    });

    it("counts a veto, unless the house rules say not", () => {
        const veto = [{ key: 0, outcome: "veto" }] as any;
        const size = (counts?: boolean) =>
            usedUp("weather", asked("weather:a"), veto, book, counts).size;
        expect(size()).toBe(1);
        expect(size(false)).toBe(0);
    });

    it("closes and opens them in the game, at the usual cost", () => {
        ask(1, "weather", "weather:wind");
        expect(isOut("weather:wind")).toBe(true);
        expect(isOut("weather:rain")).toBe(false);
        expect(isOut("radius:10km")).toBe(false);
        reply(1, { outcome: "veto" });
        expect(isOut("weather:wind")).toBe(true);
        put({ "q:rules": { ...EXPERT, veto: "again" } });
        expect(isOut("weather:wind")).toBe(false);
        ["temperature", "humidity", "rain", "air", "wind"].forEach((x, i) =>
            ask(10 + i, "weather", `weather:${x}`),
        );
        expect(isOut("weather:wind")).toBe(false);
        ask(20, "weather", "weather:wind");
        expect(askOf(20).cost ?? 1).toBe(1);
        expect(isOut("weather:wind")).toBe(true);
    });

    it("lets a normal game repeat", () => {
        put({ "q:rules": DEFAULT_RULES });
        ask(1, "matching", "matching:airport");
        expect(isOut("matching:airport")).toBe(false);
    });
});

describe("degrees", () => {
    const inside = (
        lat: number,
        lng: number,
        axis: "lat" | "lng",
        step = 0.1,
    ) => {
        const band = degreeBand(axis, { lat: 49.66, lng: 6.12 }, step);
        return turf.booleanPointInPolygon([lng, lat], band);
    };

    it("compares digits without rounding", () => {
        expect(inside(49.61, 8, "lat")).toBe(true);
        expect(inside(49.69, 5, "lat")).toBe(true);
        expect(inside(49.71, 6, "lat")).toBe(false);
        expect(inside(49.05, 6, "lat", 1)).toBe(true);
        expect(inside(50.01, 6, "lat", 1)).toBe(false);
        expect(inside(48, 6.19, "lng")).toBe(true);
        expect(inside(48, 6.09, "lng")).toBe(false);
    });

    it("keeps apart both sides of zero", () => {
        const west = turf.bbox(degreeBand("lng", { lat: 50, lng: -0.42 }));
        expect([west[0], west[2]]).toEqual([-0.5, -0.4]);
        const east = turf.bbox(degreeBand("lng", { lat: 50, lng: 0.02 }, 1));
        expect([east[0], east[2]]).toEqual([0, 1]);
        // A number computers cannot write exactly
        const exact = turf.bbox(degreeBand("lat", { lat: 0.3, lng: 0 }));
        expect([exact[1], exact[3]]).toEqual([0.3, 0.4]);
    });

    it("is finer in smaller games", () => {
        expect(degreeStep("degree-lat", "large")).toEqual({ step: 1 });
        expect(degreeStep("degree-lng", "small")).toEqual({ step: 0.1 });
        expect(degreeStep("airport", "small")).toEqual({});
        expect(
            subjectOf({
                id: "matching",
                key: 1,
                data: { type: "degree-lat" },
            } as any),
        ).toBe("matching:degree-lat");
    });
});

describe("curses", () => {
    const set = CURSES.filter((c) => c.set === "expert");

    it("has the twelve, each with help", () => {
        expect(set).toHaveLength(12);
        for (const { id } of set) expect(SPECS[id], id).toBeDefined();
    });

    it("Bermuda Triangle: photo and radar until a radar hits", () => {
        curse("bermuda-triangle");
        expect(bannedBy("weather:wind")).toBeTruthy();
        expect(bannedBy("matching:airport")).toBeTruthy();
        expect(bannedBy("radius:10km")).toBeNull();
        expect(bannedBy("photo:x-sky")).toBeNull();
        ask(1, "radius", "radius:10km");
        reply(1, { patch: { within: false } });
        expect(isOut("radius:10km")).toBe(false);
        expect(cards(1)).toMatchObject({ draw: 2, keep: 1 });
        expect(isSpent(curses.get()[0])).toBe(false);
        ask(2, "radius", "radius:10km");
        reply(2, { patch: { within: true } });
        expect(isSpent(curses.get()[0])).toBe(true);
        expect(bannedBy("weather:wind")).toBeNull();
    });

    it("Connoisseur and Beholder change the cards", () => {
        curse("connoisseur", { values: { category: "Weather" } });
        ask(1, "weather", "weather:wind");
        ask(2, "photo", "photo:x-sky");
        reply(1);
        reply(2);
        expect(cards(1)).toMatchObject({ draw: 3, keep: 1 });
        curse("beholder");
        expect(cards(1)).toMatchObject({ draw: 3, keep: 2 });
        expect(cards(2)).toBeNull();
    });

    it("Fortuna: twice the cards or none, rolled once", () => {
        curse("fortuna");
        ask(1, "matching", "matching:airport");
        reply(1, { patch: { same: false } });
        rollFortuna(1, 0);
        expect(cards(1)).toMatchObject({ draw: 4, keep: 2 });
        rollFortuna(1, 6);
        expect(cards(1)).toMatchObject({ draw: 4, keep: 2 });
        for (const [key, die] of [
            [2, 6],
            [3, 2],
        ]) {
            ask(key, "matching", `matching:${key}`);
            reply(key, { patch: { same: true } });
            rollFortuna(key, die);
        }
        expect(cards(2)).toMatchObject({ draw: 4, keep: 2 });
        expect(cards(3)).toBeNull();
    });

    it("Pocketwatch takes one from the hand", () => {
        const before = realHandLimit.get();
        expect(before).toBe(HAND_LIMIT);
        curse("pocketwatch");
        expect(realHandLimit.get()).toBe(HAND_LIMIT - 1);
    });

    it("Gearhead: as many vehicles will do", () => {
        curse("gearhead", { values: { vehicles: "7" } });
        const [own] = curses.get();
        expect(answerProblem(own, { vehicles: "6" })).toContain("7");
        expect(answerProblem(own, { vehicles: "7" })).toBeNull();
    });
});

describe("each part on its own", () => {
    const only = (id: string) => ({ ...DEFAULT_RULES, [id]: true });

    it("weather and double cards for a no, the rest as usual", () => {
        const rules = { ...DEFAULT_RULES, ...WEATHER, xNo: true };
        put({ "q:rules": rules });
        expect(askTypes("large", rules)).toEqual([
            "radius",
            "thermometer",
            "tentacles",
            "matching",
            "measuring",
            "weather",
            "photo",
        ]);
        expect(freeDistance("radius", rules)).toBe(true);
        const book = catalog("metric", "large", undefined, undefined, rules);
        const subjects = book.map((x) => x.subject);
        expect(subjects).toContain("weather:wind");
        expect(subjects).not.toContain("matching:elevation");
        expect(subjects).not.toContain("photo:x-sky");
        ask(1, "matching", "matching:airport");
        ask(2, "measuring", "measuring:airport");
        reply(1, { patch: { same: false } });
        reply(2, { patch: { hiderCloser: false } });
        expect(cards(1)).toMatchObject({ draw: 4, keep: 2 });
        expect(cards(2)).toMatchObject({ draw: 3, keep: 1 });
        expect(isOut("matching:airport")).toBe(false);
        expect(curseChoice.get().some((c) => c.set === "expert")).toBe(false);
        expect(presetOf(rules, "large")).toBeNull();
    });

    it("changes the set-up text and survives a saved rule set", () => {
        const rules = [
            ...Object.keys(SWITCHES),
            "xRadar",
            "xThermometer",
            "xPhotos",
        ];
        const seen = new Set<string>();
        for (const id of rules) {
            put({ "q:rules": only(id) });
            seen.add(JSON.stringify(setupNow.get()));
            expect(rulesSchema.parse(only(id))).toHaveProperty(id, true);
        }
        put({ "q:rules": { ...DEFAULT_RULES, measuring: false } });
        seen.add(JSON.stringify(setupNow.get()));
        put({ "q:rules": DEFAULT_RULES });
        seen.add(JSON.stringify(setupNow.get()));
        expect(seen.size).toBe(rules.length + 2);
        expect(rulesSchema.parse(EXPERT)).toEqual(EXPERT);
    });

    it("curses come with their own switch", () => {
        put({ "q:rules": only("xCurses") });
        expect(
            curseChoice.get().filter((c) => c.set === "expert"),
        ).toHaveLength(12);
    });
});

describe("single questions in a normal game", () => {
    const subjects = (rules: object) =>
        catalog("metric", "medium", undefined, undefined, {
            ...DEFAULT_RULES,
            ...rules,
        }).map((x) => x.subject);

    it("adds just the ones picked", () => {
        const wind = pickSingle("weather:wind", true, DEFAULT_RULES);
        const both = pickSingle("matching:elevation", true, wind);
        const usual = subjects({});
        expect(subjects(both).filter((x) => !usual.includes(x))).toEqual([
            "matching:elevation",
            "weather:wind",
        ]);
        expect(subjects(both)).toEqual(expect.arrayContaining(usual));
        expect(askTypes("large", { ...DEFAULT_RULES, ...both })).toContain(
            "weather",
        );
        // Back to how it was, without a trace in the set-up
        const back = pickSingle(
            "matching:elevation",
            false,
            pickSingle("weather:wind", false, both),
        );
        expect(back).toEqual({ picks: undefined });
    });

    it("can leave one out of expert mode, which is then not whole", () => {
        const rules = {
            ...EXPERT,
            ...pickSingle("weather:air", false, EXPERT),
        };
        expect(presetOf(EXPERT, "medium")).toBe("expert");
        expect(presetOf(rules, "medium")).toBeNull();
        expect(withPreset(rules, "expert")).toEqual(EXPERT);
        expect(
            subjects(rules).filter((x) => x.startsWith("weather:")),
        ).toHaveLength(4);
    });

    it("tells the others in the set-up", () => {
        const text = (rules: object) => {
            put({ "q:rules": { ...DEFAULT_RULES, ...rules } });
            return JSON.stringify(setupNow.get());
        };
        const wind = pickSingle("weather:wind", true, DEFAULT_RULES);
        expect(text(wind)).not.toBe(text({}));
        expect(rulesSchema.parse({ ...DEFAULT_RULES, ...wind }).picks).toEqual({
            "weather:wind": true,
        });
    });

    it("picks photos of either book", () => {
        const names = (photos: object | undefined, expert: boolean) =>
            photosInPlay("medium", photos as any, expert).map((x) => x.id);
        const usual = names(undefined, false);
        expect(usual.some((x) => x.startsWith("x-"))).toBe(false);
        expect(names({ picked: { "x-random": true } }, false)).toEqual([
            ...usual,
            "x-random",
        ]);
        const expert = names(undefined, true);
        expect(expert.every((x) => x.startsWith("x-"))).toBe(true);
        expect(names({ picked: { you: true } }, true)).toEqual([
            ...expert,
            "you",
        ]);
    });
});

describe("the photo of a random place", () => {
    it("stays in the zone and spreads evenly", () => {
        const station = { lat: 49.6, lng: 6.13 };
        let inner = 0;
        for (let i = 0; i < 2000; i++) {
            const place = spotPlace(station, 0.5, drawSpot());
            const away = turf.distance(
                [station.lng, station.lat],
                [place.lng, place.lat],
            );
            expect(away).toBeLessThanOrEqual(0.5001);
            if (away < 0.25) inner++;
        }
        // Half the radius is a quarter of the area
        expect(inner / 2000).toBeGreaterThan(0.2);
        expect(inner / 2000).toBeLessThan(0.3);
        expect([0, 44, 180, 359].map(windName)).toEqual([
            "north",
            "north-east",
            "south",
            "north",
        ]);
    });

    it("is on the hiders' map from the roll until the photo is sent", () => {
        const stop = openSpots.listen(() => {});
        const station = { id: "node/1", name: "Alpha", lat: 49.6, lng: 6.13 };
        hider.set({ ...INITIAL_HIDER, enabled: true, station });
        ask(1, "photo", "photo:x-random");
        ask(2, "photo", "photo:x-sky");
        expect(openSpots.get()).toEqual([]);
        drawSpotFor(1);
        expect(openSpots.get().map((x) => x.id)).toEqual([
            "photo-1-view",
            "photo-1-facing",
            "photo-1-place",
        ]);
        // The arrow points where they have to look
        const { from, to } = openSpots.get()[1] as any;
        const facing = turf.bearing([from.lng, from.lat], [to.lng, to.lat]);
        expect((facing + 360) % 360).toBeCloseTo(
            randomSpots.get()[1].facing % 360,
            0,
        );
        // For a screenshot, and on the phone of a seeker
        locationHidden.set(true);
        expect(openSpots.get()).toEqual([]);
        locationHidden.set(false);
        hider.set({ ...INITIAL_HIDER, enabled: false, station });
        expect(openSpots.get()).toEqual([]);
        hider.set({ ...INITIAL_HIDER, enabled: true, station });
        expect(openSpots.get()).toHaveLength(3);
        for (const outcome of ["answered", "veto", "cannot", "randomize"]) {
            reply(1, { outcome });
            expect(openSpots.get()).toEqual([]);
            put({ "q:reply-1": null });
            // Taken back in time: it is needed again
            expect(openSpots.get()).toHaveLength(3);
        }
        stop();
        hider.set(INITIAL_HIDER);
    });
});
