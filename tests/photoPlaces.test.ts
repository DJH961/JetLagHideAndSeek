import { describe, expect, it } from "vitest";

import {
    between,
    placesIn,
    sharpZoom,
    type View,
} from "@/components/map/photoPlaces";

const phone = { x: 390, y: 800 };
/** A phone in the middle of the world. */
const at = (zoom: number): View => {
    const world = 256 * 2 ** zoom;
    return {
        world,
        x: world * 0.53 - phone.x / 2,
        y: world * 0.35 - phone.y / 2,
    };
};

describe("the aerial photos", () => {
    it("cover the screen, with few for a coarse zoom", () => {
        const view = at(14);
        const tile = view.world / 2 ** 15;
        const places = placesIn(view, phone, 15);
        for (const x of [0, phone.x - 1])
            for (const y of [0, phone.y - 1])
                expect(places).toContainEqual({
                    z: 15,
                    x: Math.floor((view.x + x) / tile),
                    y: Math.floor((view.y + y) / tile),
                });
        expect(places.length).toBeLessThan(50);
        expect(placesIn(view, phone, 11, 1).length).toBeLessThan(12);
    });

    it("stay inside the world", () => {
        const places = placesIn({ world: 512, x: -300, y: -300 }, phone, 2, 1);
        for (const { x, y } of places) {
            expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
            expect(Math.max(x, y)).toBeLessThan(4);
        }
    });

    it("are as sharp as the screen, up to the finest there are", () => {
        expect(sharpZoom(at(14), false)).toBe(14);
        expect(sharpZoom(at(14), true)).toBe(15);
        expect(sharpZoom(at(14.4), true)).toBe(15);
        expect(sharpZoom(at(22), true)).toBe(20);
    });

    it("zoom in step with the pins", () => {
        expect(between(at(12), at(13), 1)).toEqual(at(13));
        expect(between(at(12), at(13), 0)).toEqual(at(12));
    });
});
