import { afterEach, describe, expect, it } from "vitest";

import {
    colorblindMode,
    lineColourWords,
    showColourWords,
} from "@/lib/appearance";
import { colourName } from "@/lib/colourName";
import { type Badge, fitting } from "@/maps/stopLines";

describe("colourName", () => {
    it.each([
        ["#E2001A", "red"],
        ["#F28C00", "orange"],
        ["#FFDD00", "yellow"],
        ["#009640", "green"],
        ["#95C11F", "light green"],
        ["#00A19A", "turquoise"],
        ["#009FE3", "light blue"],
        ["#0069B4", "blue"],
        ["#00205B", "dark blue"],
        ["#7B2D8E", "purple"],
        ["#E5007D", "pink"],
        ["#8B5A2B", "brown"],
        ["#000000", "black"],
        ["#FFFFFF", "white"],
        ["#808080", "grey"],
        // Buses 7, 19 and 23 in Luxembourg City
        ["#C7B2D5", "light purple"],
        ["#B6A897", "beige"],
        ["#F4A3C8", "pink"],
    ])("calls %s %s", (hex, word) => expect(colourName(hex)).toBe(word));

    it("has no word without a colour", () => {
        expect(colourName(undefined)).toBeNull();
        expect(colourName("red")).toBeNull();
    });

    it("words two lines of one station differently", () => {
        for (const pair of [
            ["#E2001A", "#B0003A"],
            ["#009640", "#00A870"],
            ["#0069B4", "#2A52BE"],
            ["#FF0000", "#C8102E"],
        ]) {
            const [a, b] = pair.map((x) => colourName(x, pair));
            expect(a).not.toBe(b);
        }
    });

    it("keeps the plain word for the same colour twice", () => {
        const pair = ["#E2001A", "#E2011A"];
        expect(colourName(pair[0], pair)).toBe("red");
    });
});

describe("writing line colours", () => {
    afterEach(() => {
        lineColourWords.set(null);
        colorblindMode.set(false);
    });

    it("goes with the colourblind mode until chosen", () => {
        const stop = showColourWords.listen(() => {});
        expect(showColourWords.get()).toBe(false);
        colorblindMode.set(true);
        expect(showColourWords.get()).toBe(true);
        lineColourWords.set(false);
        expect(showColourWords.get()).toBe(false);
        colorblindMode.set(false);
        lineColourWords.set(true);
        expect(showColourWords.get()).toBe(true);
        stop();
    });

    it("counts the words when filling a row", () => {
        const badges = ["1", "2", "3", "4"].map(
            (ref): Badge => ({ id: ref, ref, mode: "bus" }),
        );
        expect(fitting(badges, 190)).toBe(4);
        expect(fitting(badges, 190, () => "light green")).toBeLessThan(4);
    });
});
