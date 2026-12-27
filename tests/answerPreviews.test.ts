import * as turf from "@turf/turf";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const { possibleAnswers } = vi.hoisted(() => ({ possibleAnswers: vi.fn() }));

vi.mock("@/maps/answers", async (original) => ({
    ...(await original<object>()),
    possibleAnswers,
}));
vi.mock("@/maps/engine", async (original) => ({
    ...(await original<object>()),
    computeQuestionArea: vi.fn(async (_q, mapData) => mapData.features[0]),
}));
vi.mock("@/maps/reference", () => ({ findReference: vi.fn(async () => null) }));

import {
    answerPreviews,
    pickAnswer,
    startAnswerPreviews,
} from "@/lib/answerPreviews";
import { mapGeoJSON, questions } from "@/lib/context";
import { mapOverlays } from "@/lib/mapOverlays";

const square = (w: number, e: number) =>
    turf.polygon([
        [
            [w, 0],
            [e, 0],
            [e, 1],
            [w, 1],
            [w, 0],
        ],
    ]);

const answers = (split = 0.5) => [
    {
        id: "yes",
        label: "Inside",
        patch: { within: true, answered: true },
        color: "#0072B2",
        area: square(0, split),
    },
    {
        id: "no",
        label: "Outside",
        patch: { within: false, answered: true },
        color: "#D55E00",
        area: square(split, 1),
    },
];

const question = (key: number, data: object = {}): any => ({
    id: "radius",
    key,
    data: {
        lat: 0,
        lng: 0,
        radius: 1,
        unit: "miles",
        color: "red",
        drag: true,
        hidden: false,
        answered: false,
        within: true,
        ...data,
    },
});

const settle = () => vi.advanceTimersByTimeAsync(400);
const state = () => answerPreviews.get()[1] as any;

describe("answer previews", () => {
    let stop: () => void;

    beforeEach(() => {
        vi.useFakeTimers();
        possibleAnswers.mockReset().mockImplementation(async () => answers());
        mapGeoJSON.set(turf.featureCollection([square(0, 1)]) as any);
        questions.set([question(1)]);
        stop = startAnswerPreviews();
    });

    afterEach(() => {
        stop();
        vi.useRealTimers();
    });

    test("shares add up to 1 and areas are drawn", async () => {
        await settle();
        expect(state().state).toBe("ready");
        const sum = state().answers.reduce(
            (a: number, x: any) => a + x.share,
            0,
        );
        expect(sum).toBeCloseTo(1, 3);
        expect(state().answers[0].stations).toBeNull();
        expect(mapOverlays.get().answers).toHaveLength(2);
    });

    test("newest change wins", async () => {
        const resolvers: ((value: unknown) => void)[] = [];
        possibleAnswers.mockImplementation(
            () => new Promise((resolve) => resolvers.push(resolve)),
        );
        await settle();
        questions.set([question(1, { lat: 2 })]);
        await settle();
        expect(possibleAnswers.mock.calls[0][2].aborted).toBe(true);
        resolvers[1](answers(0.25));
        resolvers[0](answers(0.75));
        await settle();
        expect(state().answers[0].share).toBeCloseTo(0.25, 3);
    });

    test("picking and clearing keep the previews", async () => {
        await settle();
        questions.set([question(1)]);
        const { focusedQuestion } = await import("@/lib/appearance");
        focusedQuestion.set(1);
        pickAnswer(1, "no");
        await settle();
        expect(questions.get()[0].data).toMatchObject({
            within: false,
            answered: true,
        });
        pickAnswer(1, null);
        await settle();
        expect(questions.get()[0].data.answered).toBe(false);
        expect(possibleAnswers).toHaveBeenCalledTimes(1);
        focusedQuestion.set(null);
    });

    test("an answered question draws nothing, even in focus", async () => {
        const { focusedQuestion } = await import("@/lib/appearance");
        focusedQuestion.set(1);
        await settle();
        expect(mapOverlays.get().answers).toHaveLength(2);
        pickAnswer(1, "no");
        await settle();
        expect(mapOverlays.get().answers).toHaveLength(0);
        // The card keeps its percentages
        expect(state().answers[1].share).toBeCloseTo(0.5, 3);
        focusedQuestion.set(null);
    });

    test("picking works before the previews are ready", async () => {
        pickAnswer(1, "yes");
        await settle();
        expect(questions.get()[0].data.answered).toBe(true);
    });

    test("a failure is reported for that question only", async () => {
        possibleAnswers.mockImplementation(async (q: any) => {
            if (q.key === 1) throw new Error("Overpass down");
            return answers();
        });
        questions.set([question(1), question(2)]);
        await settle();
        expect(state()).toEqual({ state: "error", message: "Overpass down" });
        expect(answerPreviews.get()[2].state).toBe("ready");
    });

    test("unchanged questions are not recomputed", async () => {
        await settle();
        questions.set([question(1, { color: "blue", drag: false })]);
        await settle();
        expect(possibleAnswers).toHaveBeenCalledTimes(1);
    });
});
