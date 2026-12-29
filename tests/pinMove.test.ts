import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { focusedQuestion } from "@/lib/appearance";
import { addQuestion, questions, updateQuestionData } from "@/lib/context";
import { createMapController } from "@/lib/mapController";
import {
    breathe,
    commitPinMove,
    deferCommit,
    dragPin,
    endPinMove,
    holdPinMove,
    isPinMoving,
    movingPin,
    releasePinMove,
    SETTLE_MS,
    startPinMove,
} from "@/lib/pinMove";

const add = () =>
    addQuestion({ id: "radius", data: { lat: 1, lng: 2, radius: 1 } });
const data = (key: number) =>
    questions.get().find((q) => q.key === key)!.data as any;
const drop = (key: number, lat: number, lng = 2) => {
    startPinMove({ key, lat: 1, lng: 2 });
    dragPin(lat, lng);
    endPinMove(lat, lng);
};

describe("moving a pin", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        questions.set([]);
    });
    afterEach(() => {
        commitPinMove();
        vi.useRealTimers();
    });

    test("writes the question only after it has settled", () => {
        const key = add();
        drop(key, 5);
        vi.advanceTimersByTime(SETTLE_MS - 1);
        expect(data(key).lat).toBe(1);
        expect(isPinMoving()).toBe(true);
        vi.advanceTimersByTime(1);
        expect(data(key).lat).toBe(5);
        expect(isPinMoving()).toBe(false);
    });

    test("a new touch cancels the settling", () => {
        const key = add();
        drop(key, 5);
        vi.advanceTimersByTime(SETTLE_MS / 2);
        expect(holdPinMove(key)).toBe(true);
        vi.advanceTimersByTime(SETTLE_MS * 3);
        expect(data(key).lat).toBe(1);
        releasePinMove();
        vi.advanceTimersByTime(SETTLE_MS);
        expect(data(key).lat).toBe(5);
    });

    test("committing uses the new position, also of an earlier pin", () => {
        const first = add();
        const second = add();
        drop(first, 5);
        drop(second, 6);
        expect(data(first).lat).toBe(1);
        commitPinMove();
        expect(data(first).lat).toBe(5);
        expect(data(second).lat).toBe(6);
        expect(movingPin.get()).toBeNull();
    });

    test("opening another card commits", () => {
        const key = add();
        drop(key, 5);
        focusedQuestion.set(key);
        expect(data(key).lat).toBe(5);
        focusedQuestion.set(null);
    });

    test("invalid coordinates keep the last good ones", () => {
        const key = add();
        startPinMove({ key, lat: 1, lng: 2 });
        dragPin(5, 2);
        endPinMove(NaN, 500);
        commitPinMove();
        expect(data(key).lat).toBe(5);
        expect(data(key).lng).toBe(2);
    });

    test("a finger still on the pin wins over a change from elsewhere", () => {
        const key = add();
        startPinMove({ key, lat: 1, lng: 2 });
        dragPin(5, 2);
        updateQuestionData(key, { lat: 8 });
        expect(isPinMoving()).toBe(true);
        dragPin(6, 2);
        endPinMove(6, 2);
        vi.advanceTimersByTime(SETTLE_MS);
        expect(data(key).lat).toBe(6);
    });

    test("a lock from elsewhere ends the drag", () => {
        const key = add();
        startPinMove({ key, lat: 1, lng: 2 });
        dragPin(5, 2);
        updateQuestionData(key, { drag: false });
        expect(isPinMoving()).toBe(false);
        expect(data(key).lat).toBe(1);
    });

    test("a newer position from elsewhere wins", () => {
        const key = add();
        drop(key, 5);
        updateQuestionData(key, { lat: 9 });
        expect(isPinMoving()).toBe(false);
        vi.advanceTimersByTime(SETTLE_MS);
        expect(data(key).lat).toBe(9);
    });

    test("typed values wait, and commit at once on request", () => {
        const id = {};
        const run = vi.fn();
        deferCommit(id, run);
        deferCommit(id, run);
        expect(run).not.toHaveBeenCalled();
        commitPinMove();
        vi.advanceTimersByTime(SETTLE_MS);
        expect(run).toHaveBeenCalledTimes(1);
    });

    test("heavy work waits for the pin and respects abort", async () => {
        const key = add();
        startPinMove({ key, lat: 1, lng: 2 });
        const abort = new AbortController();
        const done = vi.fn();
        const failed = breathe(abort.signal).catch((e) => e.name);
        void breathe().then(done);
        abort.abort();
        expect(await failed).toBe("AbortError");
        expect(done).not.toHaveBeenCalled();
        commitPinMove();
        await vi.runAllTimersAsync();
        expect(done).toHaveBeenCalled();
    });
});

describe("map controller while a pin moves", () => {
    test("aborts that question and computes the new position", async () => {
        const calls: { lat: number; signal: AbortSignal }[] = [];
        const onChange = vi.fn();
        const controller = createMapController(
            {
                computeArea: (q: any, _data, signal) => {
                    calls.push({ lat: q.data.lat, signal });
                    return new Promise(() => {});
                },
                combine: () => null,
                breathe: () => breathe(),
                moving: movingPin,
            },
            { onChange },
        );
        const mapData: any = { type: "FeatureCollection", features: [] };
        questions.set([]);
        const key = add();
        const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

        controller.update(questions.get(), mapData);
        await tick();
        startPinMove({ key, lat: 1, lng: 2 });
        expect(calls[0].signal.aborted).toBe(true);
        onChange.mockClear();
        await tick();
        expect(onChange).not.toHaveBeenCalled();

        endPinMove(5, 2);
        commitPinMove();
        controller.update(questions.get(), mapData);
        await tick();
        expect(calls.slice(1).map((c) => c.lat)).toEqual([5]);
        controller.destroy();
    });
});
