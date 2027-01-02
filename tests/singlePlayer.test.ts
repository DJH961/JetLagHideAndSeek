// A whole round of a hider alone on one phone, with the cards in the app: the
// seekers ask by voice, so nothing may ever wait for another phone.
import * as turf from "@turf/turf";
import type { WritableAtom } from "nanostores";
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

const { stores, createSnapshot } = vi.hoisted(() => ({
    stores: {} as Record<string, WritableAtom<any>>,
    createSnapshot: vi.fn(),
}));
vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return {
        persistentAtom: (name: string, initial: unknown) =>
            (stores[name] = atom(initial)),
    };
});
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));
vi.mock("@/lib/share/api", async (original) => ({
    ...(await original<typeof import("@/lib/share/api")>()),
    createSnapshot,
}));
vi.mock("@/maps/answers", async (original) => ({
    ...(await original<typeof import("@/maps/answers")>()),
    answerChoices: async () => [{ id: "x", label: "Yes", patch: {} }],
}));

import { addQuestion, polyGeoJSON, questions } from "@/lib/context";
import {
    found,
    resultTimes,
    saveResult,
    setHouseRules,
    startHiding,
    startSeekingNow,
} from "@/lib/game/clock";
import { setDie } from "@/lib/game/curseEffects";
import { curseCard, draftOf, fail, lift, play } from "@/lib/game/curses";
import { drawFixLeft, draws, makeDraw, poolFor } from "@/lib/game/draw";
import { nextRound } from "@/lib/game/flow";
import {
    deckNow,
    discard,
    drawForQuestion,
    handLimit,
    handWorth,
    keepCards,
    kindOf,
    playSwap,
    spend,
    watchDealing,
} from "@/lib/game/hiderDeck";
import {
    askOf,
    curses,
    enterAsked,
    gameClock,
    houseRules,
    isAskedAlone,
    markAsked,
    penalties,
    records,
    reply,
    replyOf,
    results,
    sendPhotoAsk,
    startLedger,
    writeRecords,
} from "@/lib/game/ledger";
import { cardsFor } from "@/lib/game/model";
import { playMove } from "@/lib/game/move";
import { shareOwnPhotos } from "@/lib/game/ownPhotos";
import { addDraft, drafts, isOwnPhoto, loadPhoto } from "@/lib/game/photos";
import { erasable, eraseQuestions } from "@/lib/game/requests";
import { MINUTE } from "@/lib/game/rules";
import { layTrap, springTrap } from "@/lib/game/traps";
import { replyUndoLeft, undoReply } from "@/lib/game/undo";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import { sendChosen } from "@/lib/hiderController";
import { room, type RoomSession } from "@/lib/share/roomSession";

const start = Date.UTC(2026, 0, 1, 12);
const at = { lat: 49.61, lng: 6.13 };
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const deck = () => deckNow.get()!;
const data = (key: number) =>
    questions.get().find((q) => q.key === key)?.data as any;
const last = () => questions.get().at(-1)!.key;

/** Puts cards into the hand, as if they had been drawn. */
const deal = (...cards: string[]) => {
    // The first change of a round deals it
    discard([]);
    const now = stores.hiderDeck.get();
    stores.hiderDeck.set({
        ...now,
        pile: now.pile.filter((c: string) => !cards.includes(c)),
        hand: [...now.hand, ...cards],
    });
};
/** As the dialog does it: added, and with that asked. */
const enter = (question: object) => {
    addQuestion(question as any);
    enterAsked(last());
    return last();
};
const answer = async (key: number) => {
    sendChosen(key, {
        answerId: "x",
        label: "Yes",
        radius: 0.5,
        unit: "kilometers",
    });
    await wait(10);
};
/** Draws and keeps the first cards which the answer gives. */
const takeCards = (key: number) => {
    const ask = askOf(key)!;
    const given = replyOf(key)!;
    const cards = cardsFor(
        ask,
        given,
        gameClock.get(),
        given.at,
        houseRules.get(),
    );
    expect(cards, ask.label).not.toBeNull();
    drawForQuestion(key, ask.label, cards!);
    const offer = deck().offer!;
    expect(offer.cards).toHaveLength(cards!.draw);
    const kept = offer.cards.slice(0, offer.keep);
    keepCards(kept);
    expect(deck().hand).toEqual(expect.arrayContaining(kept));
    return kept;
};
const playOn = (key: number, card: string, outcome: "veto" | "randomize") => {
    reply(key, outcome);
    spend(`q:reply-${key}`, outcome, [card]);
};

const stops: (() => void)[] = [];
beforeAll(() => {
    vi.useFakeTimers();
    vi.setSystemTime(start);
    vi.stubGlobal("document", new EventTarget());
    vi.stubGlobal("window", new EventTarget());
    polyGeoJSON.set(
        turf.featureCollection([turf.bboxPolygon([6, 49.5, 6.3, 49.7])]) as any,
    );
    createSnapshot.mockRejectedValue(new Error("no room, no upload"));
    stops.push(startLedger(), watchDealing());
});
afterAll(() => {
    stops.forEach((stop) => stop());
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const begin = async () => {
    room.set(null);
    questions.set([]);
    drafts.set({});
    writeRecords(
        Object.fromEntries(Object.keys(records.get()).map((k) => [k, null])),
    );
    hider.set({
        ...INITIAL_HIDER,
        enabled: true,
        station: { id: "s", name: "Station", ...at },
    });
    setHouseRules({ veto: "block", appCards: { sets: [] } });
    startHiding({ minutes: 30, team: "Hal", hiders: [] });
    await wait(MINUTE);
};
beforeEach(begin);
const seek = async () => {
    startSeekingNow();
    await wait(1000);
};

describe("a hider alone on one phone", () => {
    it("plays a whole round, and starts the next one", async () => {
        // Prepared in the hiding time: nobody asked it yet
        const early = enter({ id: "radius", data: { ...at } });
        expect(askOf(early)).toBeUndefined();
        questions.set([]);
        await seek();
        expect(deck().hand).toEqual([]);

        // Every type of question, answered, with its cards
        const kept: string[] = [];
        for (const question of [
            { id: "radius", data: { ...at, radius: 2, unit: "kilometers" } },
            { id: "matching", data: { ...at, type: "museum-full" } },
            { id: "measuring", data: { ...at, type: "museum" } },
            {
                id: "tentacles",
                data: {
                    ...at,
                    radius: 2,
                    unit: "kilometers",
                    locationType: "museum",
                    location: false,
                },
            },
        ]) {
            const key = enter(question);
            expect(askOf(key)?.at, question.id).toBeGreaterThan(start);
            await wait(30_000);
            await answer(key);
            expect(replyOf(key)?.outcome, question.id).toBe("answered");
            kept.push(...takeCards(key));
        }

        // Its start and end are not the same moment, so somebody says when
        addQuestion({
            id: "thermometer",
            data: { latA: 49.6, lngA: 6.1, latB: 49.62, lngB: 6.12 },
        } as any);
        const warm = last();
        expect(enterAsked(warm)).toBe(false);
        expect(markAsked(warm)).toBe(true);
        await answer(warm);
        kept.push(...takeCards(warm));
        for (const card of kept) expect(deck().hand).toContain(card);
        stores.hiderDeck.set({ ...stores.hiderDeck.get(), hand: [] });

        // A photo, which is only kept here
        const photo = 0.25;
        sendPhotoAsk(photo, { subject: "photo:tree", label: "A tree" });
        await addDraft(photo, {
            blob: new Blob([new Uint8Array([1, 2, 3])]),
            width: 4,
            height: 3,
        });
        const [draft] = drafts.get()[photo];
        expect(draft.status).toBe("ready");
        expect(isOwnPhoto(draft.ref!)).toBe(true);
        expect(createSnapshot).not.toHaveBeenCalled();
        reply(photo, "answered", { photos: [draft.ref!] });
        takeCards(photo);
        stores.hiderDeck.set({ ...stores.hiderDeck.get(), hand: [] });

        // Veto: no answer, no cards, and the card is gone
        deal("veto#1", "randomize#1", "duplicate#1");
        const vetoed = enter({ id: "radius", data: { ...at, radius: 5 } });
        playOn(vetoed, "veto#1", "veto");
        expect(replyOf(vetoed)?.outcome).toBe("veto");
        expect(deck().hand).not.toContain("veto#1");
        expect(
            cardsFor(
                askOf(vetoed)!,
                replyOf(vetoed),
                gameClock.get(),
                gameClock.get()!.hidingFrom,
                houseRules.get(),
            ),
        ).toBeNull();

        // Randomize: another one is asked right here
        const first = enter({
            id: "matching",
            data: { ...at, type: "aquarium" },
        });
        playOn(first, "randomize#1", "randomize");
        const pool = poolFor(first, "metric");
        const { subject } = pool[pool.length - 1];
        expect(makeDraw(first, "metric", subject)).toMatchObject({
            typed: true,
        });
        await wait(10_000);
        const drawn = draws.get().get(first)!;
        expect(data(drawn.key)).toBeDefined();
        if (drawn.todo) markAsked(drawn.key);
        await answer(drawn.key);
        takeCards(drawn.key);

        // Powerups which draw
        stores.hiderDeck.set({ ...stores.hiderDeck.get(), hand: [] });
        deal("discard-1#1", "discard-2#1", "expand-1#1", "time-red#1");
        deal("time-orange#1", "time-yellow#1");
        const swap = (card: string, paid: string[]) => {
            playSwap(card, kindOf(card), paid);
            const { cards } = deck().offer!;
            keepCards(cards);
            expect(deck().hand).not.toContain(card);
            return cards;
        };
        expect(swap("discard-1#1", ["time-red#1"])).toHaveLength(2);
        expect(
            swap("discard-2#1", ["time-orange#1", "time-yellow#1"]),
        ).toHaveLength(3);
        swap("expand-1#1", []);
        expect(handLimit.get()).toBe(7);

        // A curse which costs a card; they fail it, and it is lifted
        stores.hiderDeck.set({ ...stores.hiderDeck.get(), hand: [] });
        deal("curse-prosperous-home#1", "time-blue#1");
        const id = play(draftOf(curseCard("prosperous-home")!, "medium"));
        spend(`q:curse-${id}`, "curse", [
            "curse-prosperous-home#1",
            "time-blue#1",
        ]);
        expect(deck().hand).toEqual([]);
        lift(id);
        expect(curses.get()[0].liftedAt).toBeGreaterThan(0);

        // A time trap which they visit
        layTrap({ id: "t", name: "Trap", ...at });
        await wait(20 * MINUTE);
        const [trap] = Object.keys(records.get())
            .filter((k) => k.startsWith("q:trap-"))
            .map((k) => k.slice("q:trap-".length));
        springTrap(trap);

        // Move stops the clock for the way
        const played = playMove(10);
        expect(played).toBeTruthy();
        expect(gameClock.get()!.pauses.length).toBeGreaterThan(0);
        await wait(11 * MINUTE);

        // Found: the hand counts, and is saved
        stores.hiderDeck.set({ ...stores.hiderDeck.get(), hand: [] });
        deal("time-red#2", "time-orange#2", "duplicate#2");
        found();
        const clock = gameClock.get()!;
        expect(deck().round).toBe(clock.hidingFrom);
        const { minutes, percent } = handWorth(deck().hand, "medium", 0);
        expect([minutes, percent]).toEqual([3 + 6 + 6, 0]);
        const times = resultTimes(clock, minutes, percent);
        expect(saveResult({ bonusMinutes: minutes, percent })).toBe(true);
        expect(results.get()[0]).toMatchObject({
            team: "Hal",
            total: times.total,
        });
        expect(times.bonus).toBeGreaterThanOrEqual(15 * MINUTE);

        nextRound(null);
        expect(gameClock.get()).toBeNull();
        expect(results.get()).toHaveLength(1);
        expect(startHiding({ minutes: 30, team: "Hal", hiders: [] })).toBe(
            true,
        );
        await wait(1000);
        expect(deck().hand).toEqual([]);
    });

    it.each([
        ["small", 2 + 4],
        ["medium", 3 + 6],
        ["large", 5 + 10],
    ] as const)("counts the bonuses of a %s game", (size, minutes) => {
        expect(handWorth(["time-red#1", "time-orange#1"], size, 0)).toEqual({
            minutes,
            percent: 0,
        });
    });

    it("takes an answer first, before anybody said it was asked", async () => {
        await seek();
        addQuestion({ id: "radius", data: { ...at } } as any);
        expect(data(last()).submittedAt).toBeUndefined();
        expect(isAskedAlone()).toBe(true);
        await answer(last());
        expect(data(last()).submittedAt).toBeGreaterThan(0);
        takeCards(last());
    });

    it("does not ask weather before it is loaded", async () => {
        await seek();
        const key = enter({
            id: "weather",
            data: { ...at, metric: "temperature" },
        });
        expect(askOf(key)).toBeUndefined();
    });

    it("draws at random, and corrects what was drawn", async () => {
        await seek();
        const key = enter({
            id: "matching",
            data: { ...at, type: "aquarium" },
        });
        reply(key, "randomize");
        // Nothing is drawn unless somebody asks for it
        await wait(5000);
        expect(draws.get().size).toBe(0);
        makeDraw(key, "metric");
        await wait(3000);
        const wrong = draws.get().get(key)!;
        expect(data(wrong.key)).toBeDefined();
        expect(drawFixLeft(key)).toBeGreaterThan(0);
        const other = poolFor(key, "metric").find(
            (x) => x.subject !== wrong.options[wrong.index].subject,
        )!;
        makeDraw(key, "metric", other.subject);
        await wait(2000);
        const right = draws.get().get(key)!;
        expect(right.options[0].subject).toBe(other.subject);
        expect(questions.get().map((q) => q.key)).toEqual([key, right.key]);
    });

    it("takes back a Veto by mistake", async () => {
        await seek();
        deal("veto#1");
        const key = enter({ id: "radius", data: { ...at } });
        playOn(key, "veto#1", "veto");
        expect(replyUndoLeft(key)).toBeGreaterThan(0);
        undoReply(key);
        expect(replyOf(key)).toBeUndefined();
        expect(deck().hand).toContain("veto#1");
        await wait(60_000);
        await answer(key);
        expect(replyOf(key)?.outcome).toBe("answered");
    });

    it("gives the minutes of a curse which they failed", async () => {
        await seek();
        const card = curseCard("drained-brain")!;
        const id = play({ ...draftOf(card, "medium"), failMinutes: 15 });
        fail(id, "seekers");
        expect(penalties.get()[0]).toMatchObject({
            minutes: -15,
            seekersAgree: true,
            hidersAgree: true,
        });
    });

    it("lets a real die say what a curse does to a question", async () => {
        await seek();
        const id = play(draftOf(curseCard("void")!, "medium"));
        await wait(1000);
        const key = enter({ id: "radius", data: { ...at } });
        await wait(100);
        setDie(key, id, 5);
        await wait(100);
        expect(replyOf(key)).toBeUndefined();
        setDie(key, id, 2);
        await wait(100);
        expect(replyOf(key)?.outcome).toBe("veto");
        setDie(key, id, 6);
        await wait(100);
        expect(replyOf(key)).toBeUndefined();
        await answer(key);
        // Answered: too late to say otherwise
        expect(setDie(key, id, 1)).toBe(false);
    });

    it("deletes all questions, asked or not, and leaves the clock", async () => {
        await seek();
        await answer(enter({ id: "radius", data: { ...at } }));
        addQuestion({ id: "radius", data: { ...at } } as any);
        sendPhotoAsk(0.75, { subject: "photo:tree", label: "A tree" });
        const clock = gameClock.get();
        expect(erasable.get().length).toBeGreaterThanOrEqual(3);
        eraseQuestions();
        expect(erasable.get()).toEqual([]);
        expect(questions.get()).toEqual([]);
        expect(askOf(0.75)).toBeUndefined();
        expect(gameClock.get()).toEqual(clock);
    });

    it("uploads the photos of this phone once there is a room", async () => {
        await seek();
        sendPhotoAsk(0.5, { subject: "photo:tree", label: "A tree" });
        await addDraft(0.5, {
            blob: new Blob([new Uint8Array([7])]),
            width: 1,
            height: 1,
        });
        const own = drafts.get()[0.5][0].ref!;
        reply(0.5, "answered", { photos: [own] });
        expect((await loadPhoto(own)).size).toBe(1);
        const all = Object.fromEntries(
            Object.entries(records.get()).map(([key, value]) => [
                key,
                { value, rev: 1, clientId: "me" },
            ]),
        );
        room.set({
            id: "r",
            key: "k",
            clientId: "me",
            name: "Hal",
            joinedAt: 0,
            state: { clientId: "me", rev: 1, clockOffset: 0, records: all },
        } as unknown as RoomSession);
        createSnapshot.mockResolvedValueOnce({ id: "up", key: "secret" });
        await shareOwnPhotos();
        expect(replyOf(0.5)?.photos?.[0]).toMatchObject({
            id: "up",
            key: "secret",
        });
    });
});
