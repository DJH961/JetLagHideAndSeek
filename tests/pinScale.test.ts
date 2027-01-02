import { expect, it } from "vitest";

import { pinScale } from "@/components/map/pinScale";
import { leanOf } from "@/components/map/playerPin";

it("makes pins smaller only when zoomed out", () => {
    expect(pinScale(18)).toBe(1);
    expect(pinScale(13)).toBe(1);
    expect(pinScale(8)).toBe(0.7);
    expect(pinScale(3)).toBe(0.7);
    for (let zoom = 8; zoom < 13; zoom++)
        expect(pinScale(zoom)).toBeLessThan(pinScale(zoom + 1));
});

it("turns a player beside a pin, and back only when clearly apart", () => {
    const pin = [{ x: 100, y: 100 }];
    const at = (x: number, lean?: "left" | "right") =>
        leanOf({ x, y: 100, lean }, pin);
    expect(at(130)).toBeUndefined();
    expect(at(110)).toBe("right");
    expect(at(95)).toBe("left");
    // A few pixels change nothing: neither the side nor whether it leans
    expect(at(95, "right")).toBe("right");
    expect(at(130, "right")).toBe("right");
    expect(at(140, "right")).toBeUndefined();
    // Smaller pins reach less far
    expect(leanOf({ x: 120, y: 100 }, pin, 0.7)).toBeUndefined();
    // The side is taken by another player
    const both = [...pin, { x: 100, y: 100, lean: "right" as const }];
    expect(leanOf({ x: 110, y: 100, lean: "right" }, both)).toBe("left");
});
