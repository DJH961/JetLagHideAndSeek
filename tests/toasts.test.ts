import { describe, expect, it } from "vitest";

import { isOld, isOutdated, keepWhile, questionOf } from "@/lib/toasts";

describe("toasts", () => {
    it("drops one whose news is over", () => {
        let answered = false;
        keepWhile("game-minute-1", () => !answered);
        expect(isOutdated("game-minute-1")).toBe(false);
        answered = true;
        expect(isOutdated("game-minute-1")).toBe(true);
        expect(isOutdated("unknown")).toBe(false);
    });

    it("tells which were up long enough", () => {
        expect(isOld(0, 3000, 2999)).toBe(false);
        expect(isOld(0, 3000, 60_000)).toBe(true);
        expect(isOld(0, false, 60_000)).toBe(false);
    });

    it("knows which question one is about", () => {
        expect(questionOf("game-submitted-0.25-1700")).toBe("0.25");
        expect(questionOf("game-seeker-0.25-1800")).toBe("0.25");
        expect(questionOf("hiders-answer")).toBeUndefined();
    });
});
