import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return { persistentAtom: (_: string, initial: unknown) => atom(initial) };
});

import { curseCard, CURSES } from "@/lib/game/curses";
import {
    canTakeBack,
    cardsOf,
    chooseSets,
    deal,
    deckNow,
    discard,
    discardFrom,
    drawForQuestion,
    drawFrom,
    handLimit,
    handWorth,
    isPaid,
    keepCards,
    keepFrom,
    kindId,
    kindOf,
    KINDS,
    NOT_DEALT,
    playSwap,
    priceOf,
    type Round,
    shuffled,
    takeBack,
} from "@/lib/game/hiderDeck";
import { gameClock, writeRecords } from "@/lib/game/ledger";

const BASE = cardsOf(["base"], CURSES);
const all = (r: Round) =>
    [...r.pile, ...r.hand, ...r.gone, ...(r.offer?.cards ?? [])].sort();
const count = (cards: string[], type: string) =>
    cards.filter((c) => kindOf(c).type === type).length;

describe("the printed sets", () => {
    it("has the 100 cards of the base game", () => {
        expect(BASE).toHaveLength(100);
        expect(new Set(BASE).size).toBe(100);
        expect(count(BASE, "bonus")).toBe(55);
        expect(count(BASE, "power")).toBe(21);
        expect(count(BASE, "curse")).toBe(24);
    });
    it("has the 80 of the expansion, but for those it cannot deal", () => {
        const extra = cardsOf(["expansion"], CURSES);
        expect(extra).toHaveLength(80 - NOT_DEALT.length);
        for (const id of NOT_DEALT) expect(curseCard(id)).toBeDefined();
        expect(KINDS.every((k) => kindOf(`${k.id}#1`) === k)).toBe(true);
    });
});

describe("one round", () => {
    it("keeps every card in exactly one place, and none comes twice", () => {
        let r = deal(BASE, 1);
        const seen: string[] = [];
        for (let i = 0; i < 40; i++) {
            r = drawFrom(r, 3, { keep: 1, label: "" });
            seen.push(...r.offer!.cards);
            expect(all(r)).toEqual([...BASE].sort());
            r = keepFrom(r, r.offer!.cards.slice(0, r.offer!.keep));
            r = discardFrom(r, r.hand.slice(5));
            expect(all(r)).toEqual([...BASE].sort());
        }
        expect(seen).toHaveLength(100);
        expect(new Set(seen).size).toBe(100);
        expect(r.pile).toEqual([]);
        expect(r.offer).toBeNull();
    });
    it("takes no second draw and no wrong number of cards", () => {
        const r = drawFrom(deal(BASE, 1), 3, { keep: 1, label: "" });
        expect(drawFrom(r, 3, { keep: 1, label: "" })).toBe(r);
        expect(keepFrom(r, [])).toBe(r);
        expect(keepFrom(r, r.offer!.cards)).toBe(r);
        expect(keepFrom(r, [r.pile[0]])).toBe(r);
    });
    it("shuffles evenly", () => {
        const firsts: Record<string, number> = { a: 0, b: 0, c: 0 };
        for (let i = 0; i < 6000; i++) firsts[shuffled(["a", "b", "c"])[0]]++;
        for (const n of Object.values(firsts)) {
            expect(Math.abs(n - 2000)).toBeLessThan(250);
        }
    });
});

describe("what curses cost", () => {
    it("understands every price of discarded cards", () => {
        for (const card of CURSES) {
            const price = priceOf(card);
            expect(!!price, card.name).toBe(/^discard/i.test(card.cost));
            if (!price || price.count === "hand" || price.minutes) continue;
            expect(price.count, card.name).toBeGreaterThan(0);
            const typed = /bonus|power|curse|veto|randomize/i.test(card.cost);
            expect(!!price.of, card.name).toBe(typed);
        }
    });
    it("checks what is paid", () => {
        const hand = ["veto#1", "time-red#1", "time-blue#1", "nothing#1"];
        const paid = (id: string, ...cards: string[]) =>
            isPaid(priceOf(curseCard(id)!), cards, hand, "small");
        expect(paid("egg-partner", "veto#1", "time-red#1")).toBe(true);
        expect(paid("egg-partner", "veto#1")).toBe(false);
        expect(paid("egg-partner", "veto#1", "nothing#1")).toBe(false);
        expect(paid("spotty-memory", "veto#1")).toBe(false);
        expect(paid("spotty-memory", "time-red#1")).toBe(true);
        expect(paid("lemon-phylactery", "veto#1")).toBe(true);
        expect(paid("void", "veto#1")).toBe(true);
        expect(paid("runner", "time-red#1")).toBe(false);
        expect(paid("runner", "time-blue#1")).toBe(true);
        expect(paid("cairn")).toBe(true);
        expect(
            isPaid(
                priceOf(curseCard("egg-partner")!),
                ["discard-me#1"],
                ["discard-me#1"],
                "small",
            ),
        ).toBe(true);
    });
});

describe("the end", () => {
    it("counts the bonuses in hand, and copies the best", () => {
        const hand = ["time-red#1", "time-blue#1", "veto#1", "duplicate#1"];
        expect(handWorth(hand, "small", 0)).toEqual({
            minutes: 26,
            percent: 0,
        });
        expect(handWorth(["duplicate#1"], "small", 0).minutes).toBe(0);
        // 10 % of five hours is more than 12 minutes
        expect(
            handWorth(
                ["time-blue#1", "time-percent-10#1", "duplicate#1"],
                "small",
                300 * 60_000,
            ),
        ).toEqual({ minutes: 12, percent: 20 });
    });
});

describe("on the phone", () => {
    const start = (hidingFrom: number) =>
        writeRecords({
            "q:game": {
                size: "small",
                hidingFrom,
                hidingMinutes: 30,
                seekFrom: null,
                foundAt: null,
                pauses: [],
                team: "A",
                hiders: [],
            },
        });
    const now = () => deckNow.get()!;
    beforeEach(() => {
        writeRecords({ "q:game": null });
        chooseSets(["base"]);
    });

    it("draws, keeps, and starts anew with the next round only", () => {
        start(1000);
        drawForQuestion(7, "Radar", { draw: 2, keep: 1 });
        const { cards } = now().offer!;
        keepCards([cards[0]]);
        expect(now().hand).toEqual([cards[0]]);
        expect(now().gone).toEqual([cards[1]]);
        // While a room loads there is no clock
        writeRecords({ "q:game": null });
        expect(now().hand).toEqual([cards[0]]);
        start(1000);
        expect(now().hand).toEqual([cards[0]]);
        start(2000);
        expect(gameClock.get()?.hidingFrom).toBe(2000);
        expect(now().hand).toEqual([]);
        drawForQuestion(8, "Radar", { draw: 2, keep: 1 });
        expect(now().pile).toHaveLength(98);
        expect(now().gone).toEqual([]);
    });

    it("draws again for a question which costs more", () => {
        start(3000);
        drawForQuestion(7, "Radar", { draw: 2, keep: 1 });
        keepCards([now().offer!.cards[0]], 2);
        expect(now()).toMatchObject({ offer: null, draws: { 7: 1 } });
        drawForQuestion(7, "Radar", { draw: 2, keep: 1 });
        keepCards([now().offer!.cards[1]], 2);
        expect(now().draws).toEqual({ 7: 2 });
    });

    it("takes a discard back until the next draw", () => {
        start(4000);
        drawForQuestion(7, "Radar", { draw: 2, keep: 2 });
        const hand = now().offer!.cards;
        keepCards(hand);
        discard([hand[0]]);
        takeBack();
        expect(now()).toMatchObject({ hand, gone: [] });
        discard([hand[0]]);
        drawForQuestion(8, "Radar", { draw: 2, keep: 1 });
        const before = now();
        takeBack();
        expect(now().hand).toEqual(before.hand);
    });

    it("gives a played card back only once what it did was undone", () => {
        start(4500);
        drawForQuestion(7, "Radar", { draw: 2, keep: 2 });
        const hand = now().offer!.cards;
        keepCards(hand);
        writeRecords({ "q:reply-9": { key: 9, at: 1, outcome: "veto" } });
        discard([hand[0]], "q:reply-9");
        expect(canTakeBack.get()).toBe(false);
        takeBack();
        expect(now().hand).toEqual([hand[1]]);
        writeRecords({ "q:reply-9": null });
        expect(canTakeBack.get()).toBe(true);
        takeBack();
        expect(now().hand).toEqual(hand);
    });

    it("plays powerups which draw", () => {
        start(5000);
        drawForQuestion(7, "Radar", { draw: 3, keep: 3 });
        const hand = now().offer!.cards;
        keepCards(hand);
        playSwap(hand[0], kindOf("discard-1#1"), []);
        expect(now().hand).toHaveLength(3);
        playSwap(hand[0], kindOf("discard-1#1"), [hand[1]]);
        expect(now().offer).toMatchObject({ keep: 2 });
        keepCards(now().offer!.cards);
        expect(now().hand).toHaveLength(3);
        expect(handLimit.get()).toBe(6);
        playSwap(hand[2], kindOf("expand-1#1"), []);
        keepCards(now().offer!.cards);
        expect(handLimit.get()).toBe(7);
        expect(kindId("time-red#3")).toBe("time-red");
    });
});
