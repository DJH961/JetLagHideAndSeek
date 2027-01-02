import { describe, expect, it } from "vitest";

import { isThere, NEAR_ENOUGH_M, offBy, pinOf } from "@/lib/game/pinCheck";
import { questionSchema } from "@/maps/schema";

/** So many metres north of the pin. */
const pin = { lat: 50, lng: 8 };
const at = (metres: number, accuracy = 10) => ({
    lat: 50 + metres / 111_195,
    lng: 8,
    accuracy,
});

describe("the pin of a question and the seekers", () => {
    it("may differ by a usual GPS error", () => {
        expect(offBy(pin, [at(NEAR_ENOUGH_M)])).toBe(0);
        expect(offBy(pin, [at(240, 200)])).toBe(0);
        expect(offBy(pin, [at(600)])).toBe(600);
    });

    it("fits if one seeker of several is there", () => {
        expect(offBy(pin, [at(900), at(20)])).toBe(0);
        expect(offBy(pin, [at(900), at(700)])).toBe(700);
    });

    it("says nothing without a good position", () => {
        expect(offBy(pin, [])).toBe(0);
        expect(offBy(pin, [at(5000, 3000)])).toBe(0);
    });

    it("is the end of a thermometer, or its start when that goes out", () => {
        const question = questionSchema.parse({
            id: "thermometer",
            data: { latA: 1, lngA: 2, latB: 3, lngB: 4 },
        });
        expect(pinOf(question)).toEqual({ lat: 3, lng: 4 });
        expect(pinOf(question, true)).toEqual({ lat: 1, lng: 2 });
    });
});

describe("asking when they get there", () => {
    it("needs a good position near the pin", () => {
        expect(isThere(pin, at(40))).toBe(true);
        expect(isThere(pin, at(80))).toBe(false);
        expect(isThere(pin, at(10, 400))).toBe(false);
    });
});
