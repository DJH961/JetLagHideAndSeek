import { describe, expect, it } from "vitest";

import { type Step, withFix } from "@/lib/endgameWalk";

/** A place so many metres east and north of a station. */
const at = (x: number, y = 0): Step => [
    Math.round((49.6 + y / 111195) * 1e6) / 1e6,
    Math.round((6.1 + x / (111195 * Math.cos((49.6 * Math.PI) / 180))) * 1e6) /
        1e6,
];
/** The same with its time, as it is stored now. */
const then = (x: number, ms: number, start: 0 | 1 = 0): Step => [
    ...(at(x) as [number, number]),
    start,
    ms / 1000,
];
const fix = (x: number, time: number, accuracy = 5) => {
    const [lat, lng] = at(x);
    return { lat, lng, accuracy, at: time };
};

describe("where a seeker walked", () => {
    it("takes real steps, not the wandering of GPS", () => {
        const one = withFix([], fix(0, 0), null);
        expect(one).toEqual([then(0, 0)]);
        expect(withFix(one, fix(2, 1000), 0)).toBe(one);
        expect(withFix(one, fix(8, 1000, 30), 0)).toBe(one);
        expect(withFix(one, fix(8, 1000), 0)).toEqual([
            then(0, 0),
            then(8, 1000),
        ]);
    });

    it("draws no way which it does not know", () => {
        const one = [at(0)];
        expect(withFix(one, fix(40, 60_000), 0)[1][2]).toBe(1);
        expect(withFix(one, fix(40, 1000), null)[1][2]).toBe(1);
        expect(withFix(one, fix(90, 1000), 0)[1][2]).toBe(1);
        // Standing for long with GPS on is no gap
        expect(withFix(one, fix(10, 600_000), 599_000)[1][2]).toBe(0);
        expect(withFix(one, fix(12, 60_000), null)[1][2]).toBe(0);
    });
});
