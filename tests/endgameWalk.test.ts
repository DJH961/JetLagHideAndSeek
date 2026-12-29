import { describe, expect, it } from "vitest";

import { partsOf, type Step, withFix } from "@/lib/endgameWalk";

/** A place so many metres east and north of a station. */
const at = (x: number, y = 0): Step => [
    Math.round((49.6 + y / 111195) * 1e6) / 1e6,
    Math.round((6.1 + x / (111195 * Math.cos((49.6 * Math.PI) / 180))) * 1e6) /
        1e6,
];
const fix = (x: number, time: number, accuracy = 5) => {
    const [lat, lng] = at(x);
    return { lat, lng, accuracy, at: time };
};

describe("where a seeker walked", () => {
    it("takes real steps, not the wandering of GPS", () => {
        const one = withFix([], fix(0, 0), null);
        expect(one).toEqual([at(0)]);
        expect(withFix(one, fix(2, 1000), 0)).toBe(one);
        expect(withFix(one, fix(8, 1000, 30), 0)).toBe(one);
        expect(withFix(one, fix(8, 1000), 0)).toEqual([at(0), at(8)]);
    });

    it("draws no way which it does not know", () => {
        const one = [at(0)];
        expect(withFix(one, fix(40, 60_000), 0)[1][2]).toBe(1);
        expect(withFix(one, fix(40, 1000), null)[1][2]).toBe(1);
        expect(withFix(one, fix(90, 1000), 0)[1][2]).toBe(1);
        // Standing for long with GPS on is no gap
        expect(withFix(one, fix(10, 600_000), 599_000)[1][2]).toBeUndefined();
        expect(withFix(one, fix(12, 60_000), null)[1][2]).toBeUndefined();
    });

    it("makes a new part where the way is unknown", () => {
        const [lat, lng] = at(100);
        const parts = partsOf([at(0), at(10), [lat, lng, 1], at(110)]);
        expect(parts.map((x) => x.length)).toEqual([2, 2]);
    });

    it("lays the way back over the way there", () => {
        const there = [0, 10, 20, 30, 40, 50, 60].map((x) => at(x));
        expect(partsOf(there)).toHaveLength(1);
        const back = [50, 40, 30, 20, 10, 0].map((x) => at(x, 2));
        const parts = partsOf([...there, ...back]);
        expect(parts).toHaveLength(2);
        // Joined, without a hole between them
        expect(parts[1][0]).toEqual(parts[0][parts[0].length - 1]);
    });
});
