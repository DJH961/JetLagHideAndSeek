import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return { persistentAtom: (_: string, initial: unknown) => atom(initial) };
});

import { AREA_PACKS } from "@/lib/areas";
import { areaCards, loadAreaCards } from "@/lib/game/areaCards";
import { setHouseRules } from "@/lib/game/clock";
import { curseCard, CURSES } from "@/lib/game/curses";
import {
    cardsOf,
    deal,
    dealHere,
    dealtBy,
    DECK_CURSES,
    deckNow,
    type DeckSet,
    deckTask,
    discard,
    discardFrom,
    drawForQuestion,
    drawFrom,
    drawId,
    handLimit,
    handWorth,
    isPaid,
    keepCards,
    keepFrom,
    kindId,
    kindOf,
    KINDS,
    lostPlay,
    mayDraw,
    playSwap,
    priceOf,
    type Round,
    settleCurse,
    shuffled,
    sortTop,
    spend,
    takeBack,
    takeBackPlay,
    usesDeck,
    watchDealing,
} from "@/lib/game/hiderDeck";
import { gameClock, records, writeRecords } from "@/lib/game/ledger";
import { layTrap, springTrap } from "@/lib/game/traps";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import { type Player, players } from "@/lib/share/gameRoom";
import { room, type RoomSession } from "@/lib/share/roomSession";

/** What both sides agree on in the set-up; null: real cards. */
const chooseSets = (sets: DeckSet[] | null, balanced?: boolean) =>
    setHouseRules({
        veto: "block",
        ...(sets && {
            appCards: {
                sets: sets.filter((x) => x !== "base") as "expansion"[],
                balanced,
            },
        }),
    });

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
        expect(extra).toHaveLength(80);
        for (const id of Object.keys(DECK_CURSES)) {
            expect(curseCard(id)).toBeDefined();
        }
        expect(KINDS.every((k) => kindOf(`${k.id}#1`) === k)).toBe(true);
    });
    it("deals the curses of an area pack only with that set on", async () => {
        await loadAreaCards(AREA_PACKS);
        const local = cardsOf(["area"], [...CURSES, ...areaCards.get()]);
        expect(local).toHaveLength(10);
        expect(local).toContain("curse-lux-1#1");
        expect(BASE.some((c) => local.includes(c))).toBe(false);
    });
});

describe("the balanced mix", () => {
    const share = (cards: string[]) =>
        ["bonus", "power", "curse"].map((type) => count(cards, type));
    it("keeps all curses and adds time bonuses and powerups", () => {
        const printed = cardsOf(["base", "expansion"], CURSES);
        const cards = cardsOf(["base", "expansion"], CURSES, true);
        expect(share(printed)).toEqual([67, 29, 74]);
        expect(share(cards)).toEqual([148, 74, 74]);
        expect(new Set(cards).size).toBe(cards.length);
        // Nothing is taken out, and each kind grows by the same factor
        for (const c of printed) expect(cards).toContain(c);
        const copies = (id: string) => cards.filter((c) => kindId(c) === id);
        expect(copies("time-red")).toHaveLength(55);
        expect(copies("veto")).toHaveLength(11);
        expect(copies("time-trap")).toHaveLength(5);
    });
    it("never deals less than the box holds", () => {
        expect(share(cardsOf(["base"], CURSES, true))).toEqual([55, 24, 24]);
    });
    it("counts for the next round only once cards were drawn", () => {
        const deal = (at: number) =>
            writeRecords({
                "q:game": {
                    size: "medium",
                    hidingFrom: at,
                    hidingMinutes: 60,
                    seekFrom: null,
                    foundAt: null,
                    pauses: [],
                    team: "",
                    hiders: [],
                },
            });
        const draw = (key: number) => {
            drawForQuestion(key, "", { draw: 1, keep: 1 });
            keepCards(deckNow.get()!.offer!.cards);
            return deckNow.get()!.pile!.length;
        };
        chooseSets(["base", "expansion"]);
        deal(700);
        chooseSets(["base", "expansion"], true);
        expect(draw(1)).toBe(305);
        chooseSets(["base"]);
        expect(draw(2)).toBe(304);
        deal(701);
        expect(draw(3)).toBe(99);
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
        expect(paid("5-minute-king", "time-red#1", "time-blue#1")).toBe(false);
        // All of the hand, or one Discard me in place of it
        expect(paid("drained-brain", "veto#1")).toBe(false);
        expect(paid("drained-brain", ...hand)).toBe(true);
        expect(
            isPaid(
                priceOf(curseCard("open-mind")!),
                ["discard-me#1"],
                ["discard-me#1", "time-blue#1"],
                "small",
            ),
        ).toBe(true);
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

/** Puts cards on top by way of a Prophet, which is what it is for. */
const sortTopFor = (top: string[], pile: string[]) => {
    const order = [...top, ...pile.filter((c) => !top.includes(c))];
    writeRecords({
        "q:curse-sort": {
            id: "sort",
            card: "prophet",
            name: "",
            task: "",
            at: 1,
            until: null,
            blocks: false,
        },
    });
    spend("q:curse-sort", "curse-prophet", []);
    settleCurse({ by: "q:curse-sort", card: "prophet" }, order);
    writeRecords({ "q:curse-sort": null });
};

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

describe("on the phone", () => {
    beforeEach(() => {
        writeRecords(
            Object.fromEntries(
                Object.keys(records.get()).map((key) => [key, null]),
            ),
        );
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
        expect(now()).toMatchObject({ offer: null, draws: { "7@0": 1 } });
        drawForQuestion(7, "Radar", { draw: 2, keep: 1 });
        keepCards([now().offer!.cards[1]], 2);
        expect(now().draws).toEqual({ "7@0": 2 });
    });

    it("takes a discard back until the next draw", () => {
        start(4000);
        drawForQuestion(7, "Radar", { draw: 2, keep: 2 });
        const hand = now().offer!.cards;
        keepCards(hand);
        discard([hand[0]]);
        takeBack();
        expect([...now().hand].sort()).toEqual([...hand].sort());
        expect(now().gone).toEqual([]);
        discard([hand[0]]);
        drawForQuestion(8, "Radar", { draw: 2, keep: 1 });
        const before = now();
        takeBack();
        expect(now().hand).toEqual(before.hand);
    });

    const handOf = (at: number, ...hand: string[]) => {
        start(at);
        chooseSets(["base", "expansion"]);
        drawForQuestion(1, "", { draw: 0, keep: 0 });
        keepCards([]);
        // Whatever the shuffle was, these are the ones on top
        const pile = now().pile!;
        sortTopFor(hand, pile);
        drawForQuestion(2, "", { draw: hand.length, keep: hand.length });
        keepCards(now().offer!.cards);
        expect(now().hand).toEqual(hand);
    };
    const curse = (id: string, card: string, more: object = {}) =>
        writeRecords({
            [`q:curse-${id}`]: {
                id,
                card,
                name: card,
                task: "",
                at: 1,
                until: null,
                blocks: false,
                ...more,
            },
        });

    it("gives a played card back only once what it did was undone", () => {
        handOf(4500, "veto#1", "time-red#1");
        writeRecords({ "q:reply-9": { key: 9, at: 1, outcome: "veto" } });
        spend("q:reply-9", "veto", ["veto#1"]);
        expect(lostPlay.get()).toBeNull();
        takeBackPlay("q:reply-9");
        expect(now().hand).toEqual(["time-red#1"]);
        // Also after more was drawn
        drawForQuestion(3, "", { draw: 1, keep: 1 });
        keepCards(now().offer!.cards);
        writeRecords({ "q:reply-9": null });
        expect(lostPlay.get()?.by).toBe("q:reply-9");
        takeBackPlay("q:reply-9");
        expect(now().hand).toContain("veto#1");
        expect(lostPlay.get()).toBeNull();
    });

    it("gives back a waiting curse, with its price, when another takes its place", () => {
        handOf(4600, "curse-egg-partner#1", "veto#1", "time-red#1");
        const wait = (id: string) =>
            writeRecords({
                "q:cursenext": { after: 1, curse: { id }, minutes: null },
            });
        wait("a");
        spend("q:curse-a", "curse-egg-partner", now().hand);
        expect(lostPlay.get()).toBeNull();
        wait("b");
        expect(lostPlay.get()?.by).toBe("q:curse-a");
        takeBackPlay("q:curse-a");
        expect(now().hand).toHaveLength(3);
        expect(now().gone).toEqual([]);
        // One which was played is not given back
        spend("q:curse-b", "curse-egg-partner", now().hand);
        curse("b", "egg-partner");
        writeRecords({ "q:cursenext": null });
        expect(lostPlay.get()).toBeNull();
    });

    it("still gives a Veto back when the question was then answered", () => {
        handOf(4650, "veto#1");
        const reply = (outcome: string) =>
            writeRecords({ "q:reply-9": { key: 9, at: 1, outcome } });
        reply("veto");
        spend("q:reply-9", "veto", ["veto#1"]);
        expect(lostPlay.get()).toBeNull();
        reply("answered");
        takeBackPlay("q:reply-9");
        expect(now().hand).toEqual(["veto#1"]);
    });

    it("draws for a question once, also when it is answered again", () => {
        handOf(4700, "veto#1");
        const { draws } = now();
        expect(draws[drawId(2)]).toBe(1);
    });

    it("lets Empty Mind take 3 cards, and nobody draws after it", () => {
        handOf(4800, "curse-empty-mind#1", "discard-1#1", "time-red#1");
        curse("e", "empty-mind");
        spend("q:curse-e", "curse-empty-mind", ["curse-empty-mind#1"]);
        expect(deckTask.get()).toEqual({ by: "q:curse-e", card: "empty-mind" });
        const wanted = ["time-blue#1", "time-black#1", "move#1"];
        settleCurse(deckTask.get()!, wanted);
        expect(now().hand).toEqual(expect.arrayContaining(wanted));
        expect(now().hand).toHaveLength(5);
        expect(now().pile).not.toContain("move#1");
        expect(deckTask.get()).toBeNull();
        expect(mayDraw.get()).toBe(false);
        playSwap("discard-1#1", kindOf("discard-1#1"), ["time-red#1"]);
        expect(now().offer).toBeNull();
    });

    it("lets the Prophet sort the top, and nothing else", () => {
        handOf(4900, "curse-prophet#1");
        curse("p", "prophet");
        spend("q:curse-p", "curse-prophet", ["curse-prophet#1"]);
        const before = now().pile!;
        const top = before.slice(0, 10).reverse();
        settleCurse(deckTask.get()!, top);
        expect(now().pile).toEqual([...top, ...before.slice(10)]);
        const same = { ...now(), pile: now().pile! };
        expect(sortTop(same, ["veto#1"])).toEqual(same);
    });

    it("takes the red cards out for the 5-Minute King", () => {
        handOf(5100, "curse-5-minute-king#1", "time-red#1", "time-red#2");
        const all = now().pile!.length;
        curse("k", "5-minute-king");
        spend("q:curse-k", "curse-5-minute-king", now().hand);
        settleCurse(deckTask.get()!);
        expect(now().pile).toHaveLength(all - 23);
        expect(now().pile!.some((c) => kindId(c) === "time-red")).toBe(false);
    });

    it("gives 5 cards and no limit once the Sniper's minute is over", () => {
        handOf(5200, "curse-sniper#1", "veto#1");
        curse("s", "sniper", { at: Date.now(), until: Date.now() + 60_000 });
        spend("q:curse-s", "curse-sniper", ["curse-sniper#1"]);
        expect(deckTask.get()).toBeNull();
        curse("s", "sniper", { at: 1, until: 2 });
        const task = deckTask.get()!;
        // An open choice comes first, and nothing is lost by it
        drawForQuestion(3, "", { draw: 2, keep: 1 });
        settleCurse(task);
        expect(deckTask.get()).toEqual(task);
        keepCards([now().offer!.cards[0]]);
        settleCurse(task);
        expect(now().offer).toMatchObject({ keep: 5 });
        keepCards(now().offer!.cards);
        expect(now().hand).toHaveLength(7);
        expect(handLimit.get()).toBe(Infinity);
    });

    it("has no limit under an Open Mind, also once it is lifted", () => {
        handOf(5300, "veto#1");
        expect(handLimit.get()).toBe(6);
        curse("o", "open-mind", { liftedAt: 5 });
        expect(handLimit.get()).toBe(Infinity);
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

describe("several hiders", () => {
    const session = (clientId: string) =>
        ({
            id: "r",
            key: "k",
            clientId,
            name: clientId,
            joinedAt: 0,
            role: "hider",
            state: { clientId, rev: 0, clockOffset: 0, records: {} },
        }) as unknown as RoomSession;
    const dealer = () => records.get()["q:dealer"];

    beforeEach(() => {
        room.set(session("Ana"));
        hider.set({ ...INITIAL_HIDER, enabled: true });
        chooseSets(null);
        players.set([]);
    });
    afterEach(() => {
        room.set(null);
        hider.set(INITIAL_HIDER);
        players.set([]);
    });

    it("lets one phone deal, and another one take over", () => {
        chooseSets(["base"]);
        writeRecords({ "q:dealer": { clientId: "Ben", name: "Ben" } });
        expect(usesDeck.get()).toBe(false);
        expect(dealtBy.get()).toBe("Ben");
        dealHere();
        expect(dealer()).toEqual({ clientId: "Ana", name: "Ana" });
        expect(usesDeck.get()).toBe(true);
        chooseSets(null);
        expect(usesDeck.get()).toBe(false);
        expect(dealtBy.get()).toBeNull();
    });

    it("lets the first of the hiders deal until one says so", () => {
        chooseSets(["base"]);
        const stop = watchDealing();
        writeRecords({ "q:dealer": null });
        const hiders = [
            { clientId: "Ben", name: "Ben" },
            { clientId: "Ana", name: "Ana" },
        ];
        writeRecords({
            "q:game": {
                size: "medium",
                hidingFrom: 8800,
                hidingMinutes: 60,
                seekFrom: null,
                foundAt: null,
                pauses: [],
                team: "",
                hiders,
            },
        });
        expect(dealtBy.get()).toBe("Ben");
        expect(dealer()).toBeUndefined();
        stop();
    });

    it("does not wait for a dealer who seeks now", () => {
        chooseSets(["base"]);
        writeRecords({ "q:dealer": { clientId: "Ben", name: "Ben" } });
        expect(dealtBy.get()).toBe("Ben");
        players.set([{ clientId: "Ben", role: "seeker" } as unknown as Player]);
        expect(dealtBy.get()).toBeNull();
    });

    it("deals anew each round, and never tells what is in the hand", () => {
        chooseSets(["base"]);
        const stop = watchDealing();
        writeRecords({ "q:dealer": null });
        start(9000);
        expect(dealer()).toEqual({ clientId: "Ana", name: "Ana" });
        drawForQuestion(1, "", { draw: 2, keep: 2 });
        keepCards(now().offer!.cards);
        expect(now().hand).toHaveLength(2);
        const sent = JSON.stringify(records.get());
        for (const card of now().hand) expect(sent).not.toContain(card);
        stop();
    });

    it("puts an undone Veto back into the hand by itself", () => {
        chooseSets(["base"]);
        const stop = watchDealing();
        start(9100);
        drawForQuestion(1, "", { draw: 1, keep: 1 });
        const [card] = now().offer!.cards;
        keepCards([card]);
        writeRecords({
            "q:ask-5": { key: 5, id: "photo", at: 1, label: "Photo" },
            "q:reply-5": { key: 5, at: 2, outcome: "veto" },
        });
        spend("q:reply-5", "veto", [card]);
        expect(now().hand).toEqual([]);
        writeRecords({ "q:reply-5": null });
        expect(now().hand).toEqual([card]);
        stop();
    });

    it("does not give a time trap back which went off at 0 min", () => {
        chooseSets(["base"]);
        start(9200);
        const id = layTrap({ id: "s", name: "S", lat: 0, lng: 0 });
        springTrap(id);
        expect(records.get()[`q:trap-${id}`]).toMatchObject({ gained: 0 });
        chooseSets(null);
        const other = layTrap({ id: "s", name: "S", lat: 0, lng: 0 });
        springTrap(other);
        expect(records.get()[`q:trap-${other}`]).toBeUndefined();
    });

    it("leaves seekers alone", () => {
        hider.set(INITIAL_HIDER);
        writeRecords({ "q:dealer": { clientId: "Ben", name: "Ben" } });
        chooseSets(["base"]);
        expect(dealtBy.get()).toBeNull();
        expect(usesDeck.get()).toBe(false);
        expect(dealer()).toMatchObject({ clientId: "Ben" });
    });
});
