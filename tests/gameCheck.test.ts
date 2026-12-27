import { beforeEach, describe, expect, it, vi } from "vitest";

import { hidingRadius, hidingRadiusUnits, questions } from "@/lib/context";
import {
    checkable,
    type CheckItem,
    checkRequest,
    checkResult,
    checkSummary,
    isPending,
    MOVED,
    preselected,
    requestCheck,
    reviewAnswer,
    sendCheck,
    trackAnswers,
} from "@/lib/game/check";
import { records, replies, writeRecords } from "@/lib/game/ledger";
import { hider, type HiderState, INITIAL_HIDER } from "@/lib/hider";
import { mapForSharing } from "@/lib/share/compare";
import { readMapState } from "@/lib/share/mapState";
import { questionHash } from "@/maps/hiderAnswer";
import { questionSchema } from "@/maps/schema";

const station = { id: "node/1", name: "Alpha", lat: 50.1234, lng: 8.4321 };

/** A radar around a point `east` degrees from the station. */
const radar = (key: number, east: number, within: boolean | null) =>
    questionSchema.parse({
        id: "radius",
        key,
        data: {
            lat: station.lat,
            lng: station.lng + east,
            radius: 2,
            unit: "kilometers",
            answered: within !== null,
            within: within ?? false,
        },
    });

const state = (patch: Partial<HiderState> = {}): HiderState => ({
    ...INITIAL_HIDER,
    enabled: true,
    station,
    endgame: "off",
    ...patch,
});

const sentFor = (
    key: number,
    basis: "station" | "spot" = "station",
    at = 1000,
) => ({
    [key]: {
        answerId: "yes",
        label: "Inside",
        basis,
        at,
        questionHash: questionHash(questions.get().find((q) => q.key === key)!),
    },
});

const review = async (hiderState = state()) => {
    hider.set(hiderState);
    const items: CheckItem[] = [];
    for (const [i, q] of checkable(questions.get(), replies.get()).entries()) {
        items.push(await reviewAnswer(q, i + 1, hiderState));
    }
    return items;
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const within = (key: number) =>
    (questions.get().find((q) => q.key === key)!.data as any).within;
const statuses = () =>
    Object.fromEntries(
        checkResult.get()!.answers.map((a) => [a.key, a.status]),
    );

beforeEach(() => {
    hidingRadius.set(0.5);
    hidingRadiusUnits.set("kilometers");
    writeRecords(
        Object.fromEntries(Object.keys(records.get()).map((k) => [k, null])),
    );
    hider.set(INITIAL_HIDER);
    // 1: right, 2: wrong, 3: not answered
    questions.set([
        radar(1, 0.01, true),
        radar(2, 0.1, true),
        radar(3, 0.1, null),
    ]);
});

describe("the hider's review", () => {
    it("finds right and wrong answers and preselects the wrong ones", async () => {
        const items = await review();
        expect(items.map((x) => [x.key, x.verdict])).toEqual([
            [1, "right"],
            [2, "wrong"],
        ]);
        expect(preselected(items)).toEqual({ 2: "no" });
    });

    it("leaves vetoed questions out", async () => {
        writeRecords({
            "q:reply-2": { key: 2, outcome: "veto", at: 1, revealAt: 1 },
        });
        expect((await review()).map((x) => x.key)).toEqual([1]);
    });

    it("does not call a spot answer wrong after the hider moved", async () => {
        const spot = { lat: station.lat, lng: station.lng, updatedAt: 2000 };
        const items = await review(
            state({ spot, sent: sentFor(2, "spot", 1000) }),
        );
        expect(items[1]).toMatchObject({ verdict: "unknown", note: MOVED });
        expect(preselected(items)).toEqual({});
    });

    it("calls it wrong while the spot is the one of back then", async () => {
        const spot = { lat: station.lat, lng: station.lng, updatedAt: 500 };
        const items = await review(
            state({ spot, sent: sentFor(2, "spot", 1000) }),
        );
        expect(items[1].verdict).toBe("wrong");
    });

    it("keeps to the basis which was used", async () => {
        // Now in the endgame far away, but it was answered from the station
        const spot = { lat: 51, lng: 9, updatedAt: 2000 };
        const items = await review(
            state({ spot, endgame: "on", sent: sentFor(1) }),
        );
        expect(items[0]).toMatchObject({ verdict: "right", basis: "station" });
    });

    it("says when a question was changed after it was answered", async () => {
        const sent = sentFor(1);
        questions.set([radar(1, 0.02, true)]);
        expect((await review(state({ sent })))[0].changed).toBe(true);
    });
});

describe("sending the check", () => {
    it("applies corrections and records only keys and statuses", async () => {
        requestCheck("Sam");
        const request = checkRequest.get()!;
        expect(isPending(request, checkResult.get())).toBe(true);
        const spot = { lat: 50.5678, lng: 8.8765, updatedAt: 2000 };
        const items = await review(state({ spot, sent: sentFor(1, "spot") }));
        sendCheck(items, preselected(items));
        await settle();

        expect(within(2)).toBe(false);
        expect(within(1)).toBe(true);
        expect(hider.get().sent[2].answerId).toBe("no");
        expect(statuses()).toEqual({ 1: "same", 2: "corrected" });
        expect(isPending(request, checkResult.get())).toBe(false);

        const result = records.get()["q:check-result"] as any;
        expect(Object.keys(result).sort()).toEqual([
            "answers",
            "at",
            "requestId",
        ]);
        for (const answer of result.answers) {
            expect(Object.keys(answer)).toEqual(["key", "status"]);
        }
        const text = JSON.stringify(result);
        expect(text).not.toMatch(
            /station|spot|basis|reason|moved|unknown|unchecked|lat|lng|Alpha/i,
        );
        expect(text).not.toMatch(/50\.\d|8\.\d/);
    });

    it("sends nothing for a wrong answer the hider leaves", async () => {
        sendCheck(await review(), {});
        expect(within(2)).toBe(true);
        expect(statuses()).toEqual({ 1: "same", 2: "same" });
    });

    it("keeps one hider's correction when a second one sends", async () => {
        requestCheck("Sam");
        const first = await review();
        sendCheck(first, preselected(first));
        await settle();
        const second = await review();
        sendCheck(second, preselected(second));
        expect(statuses()).toEqual({ 1: "same", 2: "corrected" });
        expect(within(2)).toBe(false);
    });

    it("leaves a request open after checking a single question", async () => {
        requestCheck("Sam");
        sendCheck((await review()).slice(0, 1), {});
        expect(isPending(checkRequest.get(), checkResult.get())).toBe(true);
    });
});

describe("what people are told", () => {
    it("counts answers and corrections", () => {
        const result = {
            requestId: null,
            at: 0,
            answers: [
                { key: 1, status: "same" as const },
                { key: 2, status: "corrected" as const },
            ],
        };
        expect(checkSummary(result, 2)).toMatch(
            /^All 2 answers checked at .+, 1 corrected$/,
        );
        expect(checkSummary(result, 3)).toMatch(/^2 of 3 answers/);
    });

    it("remembers what an answer was before", () => {
        const before = trackAnswers({}, [radar(1, 0, true)]);
        const after = trackAnswers(before, [radar(1, 0, false)]);
        expect(after[1]).toEqual({ now: "Outside", was: "Inside" });
        expect(trackAnswers(after, [radar(1, 0, false)])).toEqual(after);
    });
});

describe("a hider's map link", () => {
    it("has no hider data and no question nobody asked", () => {
        const shared = mapForSharing(readMapState(), state());
        expect(shared.questions.map((q) => q.key)).toEqual([1, 2]);
        expect(shared.presets).toEqual([]);
        expect(JSON.stringify(shared)).not.toContain("Alpha");
        expect(
            mapForSharing(readMapState(), INITIAL_HIDER).questions,
        ).toHaveLength(3);
    });
});

vi.setConfig({ testTimeout: 20_000 });
