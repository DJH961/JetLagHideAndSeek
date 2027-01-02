import { expect, it } from "vitest";

import { pinScale } from "@/components/map/pinScale";

it("makes pins smaller only when zoomed out", () => {
    expect(pinScale(18)).toBe(1);
    expect(pinScale(13)).toBe(1);
    expect(pinScale(8)).toBe(0.7);
    expect(pinScale(3)).toBe(0.7);
    for (let zoom = 8; zoom < 13; zoom++)
        expect(pinScale(zoom)).toBeLessThan(pinScale(zoom + 1));
});
