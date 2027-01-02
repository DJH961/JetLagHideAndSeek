import { describe, expect, it } from "vitest";

import {
    answerLeft,
    answerSpent,
    type Ask,
    deadlineOf,
    isUntimed,
} from "@/lib/game/model";

const MINUTE = 60_000;
const ask = (minutes: number): Ask => ({
    key: 1,
    type: "radius",
    subject: "radius",
    label: "Radar 1 km",
    at: 1_000_000,
    minutes,
    cost: 1,
});

describe("time since a question", () => {
    it("counts up, also past the limit", () => {
        const spent = (after: number) =>
            answerSpent(ask(5), 1_000_000 + after, null);
        expect(spent(0)).toBe(0);
        expect(spent(4 * MINUTE)).toBe(4 * MINUTE);
        expect(spent(7 * MINUTE)).toBe(7 * MINUTE);
    });

    it("has no end without a time limit", () => {
        const free = ask(Infinity);
        expect(isUntimed(free)).toBe(true);
        expect(isUntimed(ask(5))).toBe(false);
        expect(deadlineOf(free, null)).toBe(Infinity);
        expect(answerLeft(free, 9_000_000, null)).toBe(Infinity);
        expect(answerSpent(free, 9_000_000, null)).toBeNull();
    });
});
