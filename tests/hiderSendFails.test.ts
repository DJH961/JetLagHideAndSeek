import { beforeEach, describe, expect, it, vi } from "vitest";

const { load } = vi.hoisted(() => ({
    load: {} as {
        done: (choices: unknown[]) => void;
        fail: (error: Error) => void;
    },
}));

vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));
vi.mock("@/maps/answers", async (original) => ({
    ...(await original<typeof import("@/maps/answers")>()),
    answerChoices: () =>
        new Promise((done, fail) => Object.assign(load, { done, fail })),
}));

import { questions } from "@/lib/context";
import {
    enterReply,
    reply,
    replyOf,
    withdrawReply,
    writeRecords,
} from "@/lib/game/ledger";
import { MINUTE } from "@/lib/game/rules";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import { sendChosen, undoSent } from "@/lib/hiderController";
import { questionSchema } from "@/maps/schema";

const start = Date.UTC(2026, 0, 1, 12);
const KEY = 9;
const data = () => questions.get()[0].data as any;
const patch = { location: false };
const pick = (atDeadline = false) =>
    sendChosen(KEY, {
        answerId: "x",
        label: "Museum X",
        radius: 0.5,
        unit: "kilometers",
        atDeadline,
    });
const settle = () => vi.advanceTimersByTimeAsync(0);
const fail = () => {
    load.fail(new Error("no network"));
    return settle();
};
const done = () => {
    load.done([{ id: "x", label: "Museum X", patch }]);
    return settle();
};
/** Another hider's answer, as it arrives from the room. */
const theirs = (outcome: "answered" | "veto" = "answered") =>
    reply(KEY, outcome, { atDeadline: true, label: "Theirs", patch });

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(start + MINUTE);
    writeRecords({
        [`q:reply-${KEY}`]: null,
        [`q:entered-${KEY}`]: null,
        "q:game": {
            size: "medium",
            hidingFrom: start - 120 * MINUTE,
            hidingMinutes: 60,
            seekFrom: null,
            foundAt: null,
            pauses: [],
            team: "A",
            hiders: [],
        },
    });
    questions.set([
        questionSchema.parse({
            id: "tentacles",
            key: KEY,
            data: {
                lat: 49.61,
                lng: 6.13,
                radius: 2,
                unit: "kilometers",
                locationType: "museum",
                answered: false,
                submittedAt: start,
            },
        } as any),
    ]);
    hider.set({ ...INITIAL_HIDER, enabled: true });
});

describe("a hand picked answer which has to load", () => {
    it.each([true, false])(
        "writes nothing when it fails (held back: %s)",
        async (held) => {
            pick(held);
            expect(replyOf(KEY)).toBeUndefined();
            await fail();
            expect(replyOf(KEY)).toBeUndefined();
            expect(data().answered).toBe(false);
            expect(hider.get().sent).toEqual({});
        },
    );

    it.each([true, false])(
        "leaves another hider's answer which came meanwhile (held back: %s)",
        async (held) => {
            pick(held);
            theirs();
            const before = replyOf(KEY);
            await fail();
            expect(replyOf(KEY)).toEqual(before);
            expect(hider.get().sent).toEqual({});
        },
    );

    it("leaves what a seeker entered meanwhile", async () => {
        pick(true);
        enterReply(KEY, patch, "Entered");
        await fail();
        expect(replyOf(KEY)).toMatchObject({ label: "Entered" });
        expect(replyOf(KEY)?.entered).toBeTruthy();
        expect(data().answered).toBe(true);
    });

    it("sends question and reply together", async () => {
        pick();
        expect(data().answered).toBe(false);
        await done();
        expect(data()).toMatchObject({ answered: true, location: false });
        expect(replyOf(KEY)).toMatchObject({ label: "Museum X" });
        expect(hider.get().sent[KEY].label).toBe("Museum X");
    });

    it("keeps the answer sent before when a correction fails", async () => {
        pick();
        await done();
        const before = [replyOf(KEY), hider.get().sent];
        pick();
        await fail();
        expect([replyOf(KEY), hider.get().sent]).toEqual(before);
    });

    it("does not write over a veto, nor after an undo", async () => {
        pick();
        theirs("veto");
        await done();
        expect(replyOf(KEY)?.outcome).toBe("veto");
        expect(data().answered).toBe(false);

        withdrawReply(KEY);
        pick();
        undoSent(KEY);
        await done();
        expect(replyOf(KEY)).toBeUndefined();
        expect(data().answered).toBe(false);
    });
});
