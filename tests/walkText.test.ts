import { describe, expect, it, vi } from "vitest";

// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ Path: { extend: () => class {} } }));

import { visitsText } from "@/components/map/walkLayer";

describe("the times of a place on the trail", () => {
    const write = (x: number) => `21:${x}`;
    it("reads as a sentence", () => {
        expect(visitsText([14], write)).toBe("Here at 21:14");
        expect(visitsText([14, 52], write)).toBe("Here at 21:14 and 21:52");
        expect(visitsText([14, 30, 52], write)).toBe(
            "Here at 21:14, 21:30 and 21:52",
        );
        expect(visitsText([null, 52], write)).toBe(
            "Here once before and at 21:52",
        );
        expect(visitsText([null, null], write)).toBe(
            "Here 2 times, times not known",
        );
    });
});
