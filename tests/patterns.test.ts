import { afterEach, describe, expect, it } from "vitest";

import { questionColours } from "@/lib/appearance";
import { formatDistance } from "@/lib/edition";
import { type Kind, KIND_COLORS } from "@/lib/kinds";
import { PATTERN_SVG } from "@/lib/patterns";
import {
    colorOf,
    kindStyle,
    type PinColor,
    questionStyle,
} from "@/lib/questionStyle";
import { ICON_COLORS } from "@/maps/api/constants";
import type { Question } from "@/maps/schema";

describe("PATTERN_SVG", () => {
    it("draws every pattern a pin can have, in the given ink", () => {
        const patterns = (Object.keys(KIND_COLORS) as Kind[]).map(
            (kind) => kindStyle(kind, true).pattern,
        );
        // With colourblind mode each kind of question has its own
        expect(new Set(patterns).size).toBe(patterns.length);
        expect(patterns).not.toContain("solid");
        for (const pattern of patterns) {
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

describe("question colours", () => {
    afterEach(() => questionColours.set("kind"));

    const radar = (color: PinColor) =>
        ({ id: "radius", key: 1, data: { color } }) as Question;
    const COLORS = Object.keys(ICON_COLORS) as PinColor[];

    /** Contrast after WCAG. */
    const contrast = (a: string, b: string) => {
        const light = [a, b].map((hex) => {
            const [r, g, b] = [1, 3, 5].map((i) => {
                const x = parseInt(hex.slice(i, i + 2), 16) / 255;
                return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        });
        return (Math.max(...light) + 0.05) / (Math.min(...light) + 0.05);
    };

    it("are those of the kind unless chosen otherwise", () => {
        for (const colorblind of [false, true]) {
            expect(questionStyle(radar("red"), colorblind)).toEqual(
                kindStyle("radius", colorblind),
            );
        }
    });

    it("are its own ones at once, with text that can be read", () => {
        questionColours.set("own");
        for (const colorblind of [false, true]) {
            const styles = COLORS.map((c) =>
                questionStyle(radar(c), colorblind),
            );
            expect(new Set(styles.map((x) => x.fill)).size).toBe(8);
            for (const { fill, ink } of styles) {
                expect(contrast(fill, ink)).toBeGreaterThan(4.5);
            }
        }
        expect(colorOf(radar("red"), false)).toBe("#CB2B3E");
    });

    it("come with a pattern and a name each in colourblind mode", () => {
        questionColours.set("own");
        const styles = COLORS.map((c) => questionStyle(radar(c), true));
        expect(new Set(styles.map((x) => x.pattern)).size).toBe(8);
        expect(new Set(styles.map((x) => x.name)).size).toBe(8);
        expect(questionStyle(radar("orange"), true).name).toBe("orange");
    });

    it("use the first colour of a thermometer, and the kind of a photo", () => {
        questionColours.set("own");
        const thermometer = {
            id: "thermometer",
            key: 2,
            data: { colorA: "green", colorB: "red" },
        } as Question;
        expect(questionStyle(thermometer, true).name).toBe("green");
        expect(kindStyle("photo", false).fill).toBe(KIND_COLORS.photo.fill);
    });
});

describe("formatDistance", () => {
    it("shows metric distances below 1 km in whole metres", () => {
        const km = (value: number) =>
            formatDistance({ value, unit: "kilometers" });
        expect(km(0.13)).toBe("130 m");
        expect(km(0.2339)).toBe("234 m");
        expect(km(2)).toBe("2 km");
        expect(formatDistance({ value: 233.9, unit: "meters" })).toBe("234 m");
        expect(formatDistance({ value: 1500, unit: "meters" })).toBe("1.5 km");
        expect(formatDistance({ value: 0.25, unit: "miles" })).toBe("0.25 mi");
    });
});
