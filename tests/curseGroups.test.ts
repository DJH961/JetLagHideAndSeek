import * as turf from "@turf/turf";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return { persistentAtom: (_: string, initial: unknown) => atom(initial) };
});

import { ruleSections } from "@/components/rulebook/sections";
import * as areas from "@/lib/areas";
import {
    additionalMapGeoLocations,
    mapGeoJSON,
    mapGeoLocation,
    polyGeoJSON,
} from "@/lib/context";
import { areaCards, loadAreaCards } from "@/lib/game/areaCards";
import { setHouseRules } from "@/lib/game/clock";
import {
    chooseCurses,
    curseGroups,
    curseGroupsOf,
    type CurseSource,
    cursesText,
    ownCursesText,
} from "@/lib/game/curseGroups";
import { curseCard, curseNamed, CURSES } from "@/lib/game/curses";
import { setupNow, setupSentences } from "@/lib/game/flow";
import { deckCards, kindId, kindOf } from "@/lib/game/hiderDeck";
import { houseRules } from "@/lib/game/ledger";
import {
    curseChoice,
    isElsewhere,
    localCards,
    regionalPacks,
} from "@/lib/game/localCurses";
import { DEFAULT_RULES, type HouseRules } from "@/lib/game/model";
import { withPreset } from "@/lib/game/ruleChoices";
import { rulesSchema } from "@/lib/game/ruleSets";
import { ruleGroups } from "@/lib/game/ruleSummary";

type Box = [number, number, number, number];
const box = (...b: Box) => turf.featureCollection([turf.bboxPolygon(b)]) as any;
const CITY: Box = [6.08, 49.57, 6.19, 49.65];
const PARIS: Box = [2.25, 48.81, 2.42, 48.91];
const start = mapGeoLocation.get();
const rules = (more: Partial<HouseRules> = {}): HouseRules => ({
    ...DEFAULT_RULES,
    ...more,
});
const group = (id: CurseSource) => curseGroups.get().find((g) => g.id === id)!;
const choose = (id: CurseSource, on: string[]) =>
    setHouseRules({
        ...houseRules.get(),
        ...chooseCurses(houseRules.get(), group(id), on),
    });
const all = (id: CurseSource) => group(id).cards.map((c) => c.id);
const place = (name: string, b: Box) =>
    ({
        type: "Feature",
        properties: { name, extent: [b[3], b[0], b[1], b[2]] },
        geometry: {
            type: "Point",
            coordinates: [(b[1] + b[3]) / 2, (b[0] + b[2]) / 2],
        },
    }) as any;

beforeEach(() => {
    setHouseRules(rules());
    mapGeoLocation.set(start);
    additionalMapGeoLocations.set([]);
    mapGeoJSON.set(null);
    polyGeoJSON.set(null);
});
afterEach(() => vi.restoreAllMocks());

describe("before the regional curses are loaded", () => {
    it("knows none, and a failure does no harm", async () => {
        mapGeoJSON.set(box(...CITY));
        expect(regionalPacks.get().map((x) => x.id)).toEqual(["luxembourg"]);
        expect(curseGroups.get().map((g) => g.id)).not.toContain("area");
        expect(curseCard("lux-1")).toBeUndefined();
        // A card in a hand is still a curse, only without its text
        expect(kindOf("curse-lux-1#1").type).toBe("curse");
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        vi.spyOn(areas, "loadAreaFile").mockRejectedValueOnce(new Error("x"));
        await loadAreaCards(regionalPacks.get());
        expect(warn).toHaveBeenCalledOnce();
        expect(areaCards.get()).toEqual([]);
        // And is tried again
        await loadAreaCards(regionalPacks.get());
        await loadAreaCards(regionalPacks.get());
        expect(areaCards.get()).toHaveLength(10);
        expect(group("area").on).toHaveLength(10);
    });
});

describe("where the regional curses are", () => {
    beforeEach(() => loadAreaCards(areas.AREA_PACKS));
    const count = () => localCards.get().length;

    it.each<[string, Box, number]>([
        ["Luxembourg City", CITY, 10],
        ["Luxembourg as a whole", [5.73, 49.44, 6.53, 50.18], 6],
        ["Paris", PARIS, 0],
        ["Trier", [6.56, 49.7, 6.74, 49.81], 0],
        ["Lake Constance", [8.8, 47.4, 9.8, 47.85], 0],
        ["an area which only reaches in", [5.9, 49.2, 6.3, 49.52], 0],
        ["a wide one with Luxembourg in its middle", [4.9, 48.8, 7.3, 50.8], 0],
        ["France, Belgium and Germany", [-5, 42, 15, 55], 0],
    ])("%s", (_, area, cards) => {
        mapGeoJSON.set(box(...area));
        expect(count()).toBe(cards);
        mapGeoJSON.set(null);
        polyGeoJSON.set(box(...area));
        expect(count()).toBe(cards);
    });

    it("counts where most of several places is", () => {
        const both = (...boxes: Box[]) =>
            turf.featureCollection(
                boxes.map((b) => turf.bboxPolygon(b)),
            ) as any;
        // Their middle lies in France, yet most of it here
        mapGeoJSON.set(
            both([5.9, 49.55, 6.35, 49.95], [2.33, 48.85, 2.36, 48.87]),
        );
        expect(count()).toBe(6);
        mapGeoJSON.set(both([6.12, 49.6, 6.14, 49.62], PARIS));
        expect(count()).toBe(0);
        // The same before the borders are loaded
        mapGeoJSON.set(null);
        mapGeoLocation.set(place("Luxembourg", [6.12, 49.6, 6.14, 49.62]));
        expect(count()).toBe(10);
        additionalMapGeoLocations.set([
            { added: true, base: false, location: place("Paris", PARIS) },
        ]);
        expect(count()).toBe(0);
    });

    it("says nothing about them anywhere else", () => {
        mapGeoJSON.set(box(...CITY));
        setHouseRules(rules({ appCards: { sets: ["area"] } }));
        choose("area", all("area").slice(1));
        const said = () =>
            JSON.stringify([
                curseGroups.get(),
                curseChoice.get(),
                deckCards.get(),
                ruleGroups(
                    houseRules.get(),
                    "medium",
                    "metric",
                    curseGroups.get(),
                ),
                ruleSections("metric", houseRules.get()),
                setupSentences(
                    setupNow.get(),
                    setupNow
                        .get()
                        .replace('"lux-1"', "")
                        .replace('["area"]', "[]"),
                ),
            ]);
        const about = /luxemb|lux-|regional|about the place/i;
        expect(said()).toMatch(about);
        const before = houseRules.get();
        const deck = deckCards.get();
        mapGeoJSON.set(box(...PARIS));
        expect(said()).not.toMatch(about);
        expect(curseNamed("Moien")).toBeUndefined();
        expect(isElsewhere("lux-1")).toBe(true);
        // One in a hand can still be played
        expect(curseCard("lux-2")?.name).toBe("Echternach Hop");
        expect(kindOf("curse-lux-2#1").name).toBe("Echternach Hop");
        // Other choices made meanwhile leave them as they were
        choose("expansion", all("expansion"));
        choose("expansion", []);
        mapGeoJSON.set(box(...CITY));
        expect(houseRules.get()).toEqual(before);
        expect(deckCards.get()).toEqual(deck);
        expect(group("area").on).toHaveLength(9);
    });
});

describe("what is in play in a standard game", () => {
    beforeEach(async () => {
        await loadAreaCards(areas.AREA_PACKS);
        mapGeoJSON.set(box(...CITY));
    });
    const on = () =>
        Object.fromEntries(curseGroups.get().map((g) => [g.id, g.on.length]));

    it("is as before, with real cards and in the app", () => {
        expect(on()).toEqual({ base: 24, expansion: 50, expert: 0, area: 10 });
        expect(ownCursesText(curseGroups.get())).toBeUndefined();
        setHouseRules(rules({ appCards: {} }));
        expect(on()).toEqual({ base: 24, expansion: 0, expert: 0, area: 0 });
        expect(ownCursesText(curseGroups.get())).toBeUndefined();
        expect(deckCards.get()).toHaveLength(100);
    });
    it("reads the rules which are stored already", () => {
        setHouseRules(rules({ cardsOff: ["lux-2"] }));
        expect(on().area).toBe(9);
        setHouseRules(
            rules({
                cardsOff: ["lux-2"],
                appCards: { sets: ["area", "expansion"] },
            }),
        );
        expect(on()).toEqual({ base: 24, expansion: 50, expert: 0, area: 9 });
        expect(deckCards.get()).toHaveLength(100 + 80 + 9);
    });
    it("has the expert expansion with Expert, and keeps what is left out", () => {
        setHouseRules(rules({ cardsOff: ["cairn"] }));
        setHouseRules(withPreset(houseRules.get(), "expert"));
        expect(on()).toMatchObject({ base: 23, expert: 12 });
        setHouseRules(withPreset(houseRules.get(), "standard"));
        expect(houseRules.get()).toEqual(rules({ cardsOff: ["cairn"] }));
    });
});

describe("choosing", () => {
    beforeEach(async () => {
        await loadAreaCards(areas.AREA_PACKS);
        mapGeoJSON.set(box(...CITY));
    });
    const sources = ["base", "expansion", "expert", "area"] as const;

    for (const appCards of [undefined, {}]) {
        const how = appCards ? "in the app" : "with real cards";
        it.each(sources)(`works the same for all, ${how}: %s`, (id) => {
            setHouseRules(rules({ appCards }));
            const others = () =>
                curseGroups
                    .get()
                    .filter((g) => g.id !== id)
                    .map((g) => g.on);
            const before = others();
            const ids = all(id);
            const played = () =>
                appCards
                    ? deckCards
                          .get()
                          .map((c) => kindId(c).replace("curse-", ""))
                          .filter((x) => ids.includes(x))
                    : curseChoice
                          .get()
                          .map((c) => c.id)
                          .filter((x) => ids.includes(x));
            // A single one, also while the group is off
            choose(id, []);
            expect(group(id).on).toEqual([]);
            expect(played()).toEqual([]);
            choose(id, [ids[1]]);
            expect(group(id).on).toEqual([ids[1]]);
            expect(played()).toEqual([ids[1]]);
            choose(id, ids);
            expect(group(id).on).toEqual(ids);
            expect(played()).toEqual(ids);
            expect(houseRules.get().cardsOff).toBeUndefined();
            expect(others()).toEqual(before);
        });
    }
    it("can leave all of them out within what a saved set may hold", () => {
        for (const id of sources) choose(id, []);
        expect(cursesText(curseGroups.get())).toBe("None");
        expect(rulesSchema.parse(houseRules.get())).toEqual(houseRules.get());
    });
    it("is said in words", () => {
        choose("expert", all("expert"));
        choose("area", all("area").slice(4));
        expect(cursesText(curseGroups.get())).toBe(
            "24 of the base game, 50 of the expansion pack, 12 of the expert expansion, 6 regional",
        );
        expect(ownCursesText(curseGroups.get())).toBe(
            "12 curses of the expert expansion, 6 of 10 regional curses",
        );
        expect(curseGroupsOf(rules()).map((g) => g.id)).toEqual([
            "base",
            "expansion",
            "expert",
        ]);
        expect(CURSES.some((c) => c.set === "area")).toBe(false);
    });
});
