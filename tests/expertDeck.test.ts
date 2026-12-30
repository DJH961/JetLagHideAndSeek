import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return { persistentAtom: (_: string, initial: unknown) => atom(initial) };
});

import { categoriesOf } from "@/components/cards/categories";
import { catalog } from "@/lib/game/catalog";
import { setHouseRules } from "@/lib/game/clock";
import { curseCard, CURSES } from "@/lib/game/curses";
import {
    canKeep,
    cardsOf,
    deal,
    deckCards,
    deckNow,
    drawForQuestion,
    FIVE,
    handLimit,
    isPaid,
    kindId,
    kindOf,
    onlyBonuses,
    priceOf,
    wholePrice,
} from "@/lib/game/hiderDeck";
import { records, writeRecords } from "@/lib/game/ledger";
import { curseChoice } from "@/lib/game/localCurses";
import { DEFAULT_RULES } from "@/lib/game/model";
import { withPreset } from "@/lib/game/ruleChoices";
import { askTypes, isNo } from "@/lib/game/rules";

const EXPERT = CURSES.filter((c) => c.set === "expert");
const price = (id: string) => priceOf(curseCard(id)!)!;
const start = (hidingFrom: number) =>
    writeRecords({
        "q:game": {
            size: "small",
            hidingFrom,
            hidingMinutes: 30,
            seekFrom: null,
            foundAt: null,
            pauses: [],
            team: "",
            hiders: [],
        },
    });
const play = (card: string) =>
    writeRecords({
        [`q:curse-${card}`]: {
            id: card,
            card,
            name: card,
            task: "",
            at: 1,
            until: null,
            blocks: false,
        },
    });

const clear = () =>
    writeRecords(
        Object.fromEntries(
            Object.keys(records.get()).map((key) => [key, null]),
        ),
    );
beforeEach(clear);
afterEach(clear);

describe("a game without expert rules", () => {
    it("knows nothing of the expert pack", () => {
        setHouseRules({ ...DEFAULT_RULES, appCards: {} });
        start(1000);
        expect(curseChoice.get().some((c) => c.set === "expert")).toBe(false);
        expect([...deckCards.get()].sort()).toEqual(
            cardsOf(["base"], CURSES).sort(),
        );
        expect(deckNow.get()?.hand).toEqual([]);
        expect(askTypes("medium", DEFAULT_RULES)).not.toContain("weather");
        for (const size of ["small", "medium", "large"] as const) {
            const subjects = catalog(
                "metric",
                size,
                undefined,
                undefined,
                DEFAULT_RULES,
            ).map((x) => x.subject);
            expect(subjects.filter((x) => /weather|degree/.test(x))).toEqual(
                [],
            );
            expect(subjects).not.toContain("matching:foreign-country");
            expect(subjects.some((x) => x.startsWith("measuring:"))).toBe(true);
        }
        const names = categoriesOf("matching", DEFAULT_RULES).map(
            (c) => c.value,
        );
        for (const x of ["elevation", "ecoregion", "sea", "foreign-country"]) {
            expect(names).not.toContain(x);
        }
    });
    it("is the same again after expert mode was on and off", () => {
        setHouseRules({ ...DEFAULT_RULES, appCards: {} });
        const before = deckCards.get();
        const usual = { ...DEFAULT_RULES, appCards: {} };
        const expert = withPreset(usual, "expert");
        setHouseRules(expert);
        expect(deckCards.get()).not.toEqual(before);
        expect(withPreset(expert, "standard")).toEqual(usual);
        setHouseRules(withPreset(expert, "standard"));
        expect(deckCards.get()).toEqual(before);
    });
});

describe("the app's deck in expert mode", () => {
    it("has one of each expert curse, only with that rule", () => {
        setHouseRules({ veto: "block", appCards: {}, xCurses: true });
        const cards = deckCards.get();
        expect(EXPERT.length).toBeGreaterThan(5);
        for (const { id } of EXPERT) {
            const copies = cards.filter((c) => kindId(c) === `curse-${id}`);
            expect(copies).toHaveLength(1);
        }
    });
    it("starts with a veto out of the deck, not an extra one", () => {
        setHouseRules({ veto: "block", appCards: {}, xVeto: true });
        start(1000);
        expect(deckNow.get()?.hand).toEqual(["veto#1"]);
        drawForQuestion(1, "Radar", { draw: 2, keep: 1 });
        const now = deckNow.get()!;
        expect(now.hand).toEqual(["veto#1"]);
        const all = [...now.pile!, ...now.hand, ...now.offer!.cards];
        expect(all).toHaveLength(100);
        expect(new Set(all).size).toBe(100);
    });
    it("holds fewer cards with a Pocketwatch", () => {
        setHouseRules({ veto: "block", appCards: {}, xCurses: true });
        start(1000);
        const usual = handLimit.get();
        play("pocketwatch");
        expect(handLimit.get()).toBe(usual - 1);
    });
    it("counts all time bonuses of a draw as one card with it", () => {
        const offer = {
            cards: ["time-red#1", "time-red#2", "veto#1", "move#1"],
            keep: 1,
            asOne: true as const,
        };
        expect(canKeep(offer, ["time-red#1", "time-red#2"])).toBe(true);
        expect(canKeep(offer, ["time-red#1", "veto#1"])).toBe(false);
        expect(canKeep(offer, ["veto#1"])).toBe(true);
        const usual = { cards: offer.cards, keep: 1 };
        expect(canKeep(usual, ["time-red#1", "time-red#2"])).toBe(false);
    });
    it("leaves only time bonuses for a Sandman", () => {
        const before = deal(cardsOf(["base"], CURSES), 1);
        const after = onlyBonuses(before);
        expect(after.pile).toHaveLength(55);
        expect(after.pile.every((c) => kindOf(c).type === "bonus")).toBe(true);
        expect(after.pile.length + after.gone.length).toBe(100);
    });
    it("asks for the whole hand but the time bonuses", () => {
        const cost = EXPERT.map((c) => priceOf(c)).find((p) => p?.keepsBonuses);
        expect(cost).toBeDefined();
        const hand = [`${FIVE}#1`, "veto#1", "move#1"];
        expect(wholePrice(cost!, hand)).toEqual(["veto#1", "move#1"]);
        expect(isPaid(cost!, ["veto#1", "move#1"], hand, "small")).toBe(true);
        expect(isPaid(cost!, ["veto#1"], hand, "small")).toBe(false);
    });
    it("lets the app pick a random card for the expert curses only", () => {
        const random = CURSES.filter((c) => priceOf(c)?.random);
        expect(random.length).toBeGreaterThan(0);
        expect(random.every((c) => c.set === "expert")).toBe(true);
        expect(price("rochambeau").minutes).toEqual([30, 30, 30]);
    });
});

describe("double cards for a no", () => {
    it("does not count that there is none of it", () => {
        expect(isNo("matching", { same: false })).toBe(true);
        expect(isNo("matching", { same: false, none: true })).toBe(false);
    });
});
