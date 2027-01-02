import { expect, it } from "vitest";

import { pinScale } from "@/components/map/pinScale";

/** Of the question pin, and of a player's. */
const [OWN, PLAYER] = [52, 47];

it("makes question pins larger than players, and small only far out", () => {
    for (const zoom of [11, 13, 16])
        expect(pinScale(zoom) * OWN).toBeGreaterThan(PLAYER);
    expect(pinScale(13)).toBe(pinScale(18));
    expect(pinScale(9) * OWN).toBeLessThan(PLAYER);
    expect(pinScale(4)).toBe(0.75);
    for (let zoom = 8; zoom < 13; zoom++)
        expect(pinScale(zoom)).toBeLessThan(pinScale(zoom + 1));
});
