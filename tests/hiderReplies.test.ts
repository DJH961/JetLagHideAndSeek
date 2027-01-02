import { beforeEach, describe, expect, it, vi } from "vitest";

const { picks } = vi.hoisted(() => ({
    picks: [] as [number, string | null][],
}));

vi.mock("@/lib/answerPreviews", () => ({
    pickAnswer: (key: number, id: string | null) => picks.push([key, id]),
}));
vi.mock("@/maps/hiderAnswer", async (original) => ({
    ...(await original<typeof import("@/maps/hiderAnswer")>()),
    determineHiderAnswer: async () => ({
        status: "ok",
        answerId: "no",
        label: "Outside",
        patch: { within: false },
        basis: "station",
        reason: "",
        closeCall: false,
    }),
}));

import { cardsDue, noCardsReason } from "@/components/game/CardReminder";
import { hidingRadius, hidingRadiusUnits, questions } from "@/lib/context";
import {
    asks,
    confirmDrawn,
    replies,
    replyOf,
    startLedger,
    writeRecords,
} from "@/lib/game/ledger";
import {
    type Ask,
    type GameClock,
    hidingTime,
    type Reply,
} from "@/lib/game/model";
import { MINUTE } from "@/lib/game/rules";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import {
    cancelChange,
    changeSent,
    hiderAnswers,
    isChanging,
    recompute,
    sendAnswer,
    sendChosen,
    showNow,
    undoSent,
} from "@/lib/hiderController";
import { questionSchema } from "@/maps/schema";

const start = Date.UTC(2026, 0, 1, 12);
const station = { id: "node/1", name: "Alpha", lat: 50, lng: 8 };

const question = (key: number) =>
    questionSchema.parse({
        id: "radius",
        key,
        data: {
            lat: 50,
            lng: 8.04,
            radius: 2,
            unit: "kilometers",
            answered: false,
            submittedAt: start,
        },
    });

const clock = {
    size: "medium",
    hidingFrom: start - 120 * MINUTE,
    hidingMinutes: 60,
    seekFrom: null,
    foundAt: null,
    pauses: [],
    team: "A",
    hiders: [],
};

const data = () => questions.get()[0].data as any;

let key = 100;

/** A fresh question with a computed answer. */
const open = async (withClock = true) => {
    writeRecords({ "q:game": withClock ? clock : null });
    hidingRadius.set(0.5);
    hidingRadiusUnits.set("kilometers");
    questions.set([question(++key)]);
    hider.set({ ...INITIAL_HIDER, enabled: true, station });
    recompute();
    await vi.advanceTimersByTimeAsync(0);
    expect(hiderAnswers.get()[key].state).toBe("ready");
};

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(start + MINUTE);
    picks.length = 0;
});

describe("replies of the hiders", () => {
    it("leaves the question alone until a held back answer is due", async () => {
        vi.stubGlobal("document", {
            addEventListener: () => {},
            removeEventListener: () => {},
        });
        const stop = startLedger();
        await open();

        expect(sendAnswer(key, { atDeadline: true })).toBe(true);
        expect(picks).toEqual([]);
        expect(data().answered).toBe(false);
        expect(replyOf(key)).toMatchObject({
            revealAt: start + 5 * MINUTE,
            patch: { within: false },
            label: "Outside",
        });
        // Done: not worked out again while it waits
        recompute();
        expect(hiderAnswers.get()[key]).toBeUndefined();

        await vi.advanceTimersByTimeAsync(5 * MINUTE);
        expect(data()).toMatchObject({ answered: true, within: false });
        recompute();
        expect(hiderAnswers.get()[key]).toBeUndefined();
        stop();
        vi.unstubAllGlobals();
    });

    it("can be changed or shown before the reveal", async () => {
        await open();
        sendAnswer(key, { atDeadline: true });
        undoSent(key);
        expect(replyOf(key)).toBeUndefined();
        expect(hider.get().sent).toEqual({});

        recompute();
        await vi.advanceTimersByTimeAsync(0);
        sendAnswer(key, { atDeadline: true });
        confirmDrawn(key);
        showNow(key);
        // Cards stay drawn
        expect(replyOf(key)).toMatchObject({
            revealAt: start + MINUTE,
            drawnAt: start + MINUTE,
        });
    });

    it("holds back a hand-picked answer with its patch", async () => {
        await open();
        sendChosen(key, {
            answerId: "yes",
            label: "Inside",
            radius: 0.5,
            unit: "kilometers",
            atDeadline: true,
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(picks).toEqual([]);
        expect(replyOf(key)).toMatchObject({
            patch: { within: true },
            revealAt: start + 5 * MINUTE,
        });
    });

    it("keeps the sent answer in force until the corrected one is sent", async () => {
        await open();
        vi.setSystemTime(start + 8 * MINUTE);
        sendAnswer(key);
        questions.set([
            {
                ...questions.get()[0],
                data: { ...data(), answered: true, within: false },
            } as any,
        ]);
        const sent = replyOf(key);
        const late = () =>
            hidingTime(
                clock as unknown as GameClock,
                asks.get(),
                replies.get(),
                [],
                Date.now(),
            ).late;
        expect(late()).toBe(3 * MINUTE);

        vi.setSystemTime(start + 20 * MINUTE);
        changeSent(key);
        await vi.advanceTimersByTimeAsync(0);
        expect(isChanging(key)).toBe(true);
        expect(hiderAnswers.get()[key].state).toBe("ready");
        expect(replyOf(key)).toEqual(sent);
        expect(data().answered).toBe(true);
        expect(late()).toBe(3 * MINUTE);

        cancelChange(key);
        expect(isChanging(key)).toBe(false);
        expect(hiderAnswers.get()[key]).toBeUndefined();
        expect(replyOf(key)).toEqual(sent);
        expect(picks).toEqual([[key, "no"]]);

        changeSent(key);
        // What was seen cannot be held back any more
        sendChosen(key, {
            answerId: "yes",
            label: "Inside",
            radius: 0.5,
            unit: "kilometers",
            atDeadline: true,
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(isChanging(key)).toBe(false);
        expect(data()).toMatchObject({ answered: true, within: true });
        expect(replyOf(key)).toEqual({
            ...sent,
            label: "Inside",
            patch: { answered: true, within: true },
        });
        expect(late()).toBe(3 * MINUTE);
    });

    it("keeps a held back answer while it is corrected", async () => {
        await open();
        sendAnswer(key, { atDeadline: true });
        const sent = replyOf(key);
        changeSent(key);
        expect(replyOf(key)).toEqual(sent);
        sendChosen(key, {
            answerId: "yes",
            label: "Inside",
            radius: 0.5,
            unit: "kilometers",
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(replyOf(key)).toMatchObject({
            label: "Inside",
            patch: { within: true },
            revealAt: start + 5 * MINUTE,
        });
    });

    it("sends at once when the time is up", async () => {
        await open();
        vi.setSystemTime(start + 8 * MINUTE);
        sendAnswer(key, { atDeadline: true });
        expect(picks).toEqual([[key, "no"]]);
        expect(replyOf(key)!.revealAt).toBe(start + 8 * MINUTE);
        // Goes along, in case a seeker enters another answer meanwhile
        expect(replyOf(key)!.patch).toEqual({ within: false });
    });

    it("keeps nothing without a room and without a clock", async () => {
        await open(false);
        sendAnswer(key, { atDeadline: true });
        expect(picks).toEqual([[key, "no"]]);
        expect(replyOf(key)).toBeUndefined();
    });
});

describe("the card reminder", () => {
    const ask = (patch: Partial<Ask> = {}): Ask => ({
        key: 1,
        type: "matching",
        subject: "matching:park",
        label: "Matching park",
        at: 0,
        minutes: 5,
        cost: 2,
        ...patch,
    });
    const reply = (patch: Partial<Reply> = {}): Reply => ({
        key: 1,
        outcome: "answered",
        at: MINUTE,
        revealAt: 5 * MINUTE,
        ...patch,
    });

    it("asks to draw right after sending, until confirmed", () => {
        expect(cardsDue([ask()], [], null)).toEqual([]);
        expect(cardsDue([ask()], [reply()], null)).toMatchObject([
            { key: 1, cards: { draw: 3, keep: 1, times: 2 } },
        ]);
        expect(cardsDue([ask()], [reply({ drawnAt: 1 })], null)).toEqual([]);
    });

    it("gives the reason when there are no cards", () => {
        for (const patch of [
            { outcome: "veto" as const },
            { at: 6 * MINUTE },
        ]) {
            const rules = { veto: "block" as const, noCards: true };
            expect(cardsDue([ask()], [reply(patch)], null, rules)).toEqual([]);
            expect(
                noCardsReason(ask(), reply(patch), null, rules),
            ).not.toBeNull();
        }
        expect(noCardsReason(ask(), reply(), null)).toBeNull();
    });

    it("says nothing for a randomize, whose cards come with the new one", () => {
        const drawn = ask({ key: 2, subject: "matching:museum" });
        const away = reply({ outcome: "randomize" });
        expect(noCardsReason(ask(), away, null)).toBeNull();
        expect(cardsDue([ask(), drawn], [away], null)).toEqual([]);
        const due = cardsDue(
            [ask(), drawn],
            [away, reply({ key: 2, at: 2 * MINUTE })],
            null,
        );
        expect(due.map((d) => d.key)).toEqual([2]);
    });
});
