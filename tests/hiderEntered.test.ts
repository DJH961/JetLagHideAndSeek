import { beforeEach, describe, expect, it, vi } from "vitest";

const { truth } = vi.hoisted(() => ({ truth: { within: false } }));

vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));
vi.mock("@/maps/hiderAnswer", async (original) => ({
    ...(await original<typeof import("@/maps/hiderAnswer")>()),
    determineHiderAnswer: async () => ({
        status: "ok",
        answerId: truth.within ? "yes" : "no",
        label: truth.within ? "Inside" : "Outside",
        patch: { within: truth.within },
        basis: "station",
        reason: "",
        closeCall: false,
    }),
}));

import { hidingRadius, hidingRadiusUnits, questions } from "@/lib/context";
import { enterReply, replyOf, writeRecords } from "@/lib/game/ledger";
import { MINUTE } from "@/lib/game/rules";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import {
    hiderAnswers,
    recompute,
    sendAnswer,
    sendChosen,
    showNow,
    takeBackReply,
    undoSent,
} from "@/lib/hiderController";
import { questionSchema } from "@/maps/schema";

const start = Date.UTC(2026, 0, 1, 12);
const data = () => questions.get()[0].data as any;
let key = 500;
const entry = () => replyOf(key)!;
const chosen = (answerId: string, label: string) =>
    sendChosen(key, {
        answerId,
        label,
        radius: 0.5,
        unit: "kilometers",
        atDeadline: true,
    });

/** A question a seeker answered with "Inside" after three minutes. */
beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(start);
    truth.within = false;
    writeRecords({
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
    hidingRadius.set(0.5);
    hidingRadiusUnits.set("kilometers");
    questions.set([
        questionSchema.parse({
            id: "radius",
            key: ++key,
            data: {
                // Elsewhere each time: worked out answers are kept
                lat: 50 + key / 1e4,
                lng: 8.04,
                radius: 2,
                unit: "kilometers",
                answered: false,
                submittedAt: start,
            },
        }),
    ]);
    hider.set({
        ...INITIAL_HIDER,
        enabled: true,
        station: { id: "node/1", name: "Alpha", lat: 50, lng: 8 },
    });
    vi.setSystemTime(start + 3 * MINUTE);
    enterReply(key, { within: true }, "Inside");
    vi.setSystemTime(start + 4 * MINUTE);
});

const work = async () => {
    recompute();
    await vi.advanceTimersByTimeAsync(0);
};

describe("an answer a seeker entered", () => {
    it("is not taken for one of the hider", async () => {
        expect(data()).toMatchObject({ answered: true, within: true });
        await work();
        expect(hiderAnswers.get()[key]?.state).toBe("ready");
        // Not theirs to show, undo or take back
        showNow(key);
        undoSent(key);
        expect(takeBackReply(key)).toBe(false);
        expect(entry().entered).toBeTruthy();
        expect(data()).toMatchObject({ answered: true, within: true });
    });

    it("is confirmed by the same answer, and keeps its time", async () => {
        truth.within = true;
        await work();
        const at = entry().at;
        expect(sendAnswer(key)).toBe(true);
        expect(entry()).toMatchObject({ at, label: "Inside" });
        expect(entry().entered).toBeUndefined();
        await work();
        expect(hiderAnswers.get()[key]).toBeUndefined();
    });

    it("is corrected by another one, with its time and at once", async () => {
        await work();
        const at = entry().at;
        // What the seekers play with cannot be held back
        expect(sendAnswer(key, { atDeadline: true })).toBe(true);
        expect(entry()).toMatchObject({
            at,
            revealAt: at,
            label: "Outside",
            patch: { within: false },
        });
        expect(entry().entered).toBeUndefined();
        expect(data()).toMatchObject({ answered: true, within: false });
    });

    it("is confirmed or corrected by hand as well", async () => {
        const at = entry().at;
        chosen("no", "Outside");
        await vi.advanceTimersByTimeAsync(0);
        expect(entry()).toMatchObject({
            at,
            label: "Outside",
            patch: { within: false },
        });
        expect(entry().entered).toBeUndefined();
        expect(data().within).toBe(false);
    });

    it("is confirmed by tapping the same answer", () => {
        const at = entry().at;
        chosen("yes", "Inside");
        expect(entry()).toMatchObject({ at, label: "Inside" });
        expect(entry().entered).toBeUndefined();
        expect(hider.get().sent[key].answerId).toBe("yes");
    });
});
