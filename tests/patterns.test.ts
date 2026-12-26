import { describe, expect, it } from "vitest";

import { PATTERN_SVG } from "@/lib/patterns";
import { pinStyle } from "@/lib/questionStyle";
import { ICON_COLORS } from "@/maps/api/constants";

describe("PATTERN_SVG", () => {
    it("draws every pattern a pin can have, in the given ink", () => {
        for (const color of Object.keys(ICON_COLORS)) {
            const { pattern } = pinStyle(color as "red", true);
            expect(PATTERN_SVG[pattern]).toBeDefined();
        }
        for (const [name, draw] of Object.entries(PATTERN_SVG)) {
            const { size, body } = draw("#123456");
            expect(size).toBeGreaterThan(0);
            if (name === "solid") expect(body).toBe("");
            else expect(body).toContain("#123456");
        }
    });

    it("gives every pattern its own tile", () => {
        const bodies = Object.values(PATTERN_SVG).map((x) => x("#000").body);
        expect(new Set(bodies).size).toBe(bodies.length);
    });
});
