import { expect, it } from "vitest";

import { pinScale } from "@/components/map/pinScale";

it("makes question pins smaller only when zoomed out", () => {
    expect(pinScale(16)).toBe(1);
    expect(pinScale(14)).toBe(1);
    // As high as a player's pin: 47 of 52 pixels
    expect(pinScale(13) * 52).toBeCloseTo(48, 0);
    expect(pinScale(4)).toBe(0.65);
    for (let zoom = 9; zoom < 14; zoom++)
        expect(pinScale(zoom)).toBeLessThan(pinScale(zoom + 1));
});
