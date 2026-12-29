import { expect, it } from "vitest";

import { stringify } from "@/lib/mapController";
import { questionHash } from "@/maps/hiderAnswer";
import { questionSchema } from "@/maps/schema";

const draft = (extra: object = {}) =>
    questionSchema.parse({
        id: "radius",
        key: 1,
        data: { lat: 49.6, lng: 6.1, color: "red", ...extra },
    });

it("keeps the lock of a pin, which changes nothing else", () => {
    const locked = draft({ pinLocked: true });
    expect(locked.data.pinLocked).toBe(true);
    expect(questionHash(locked)).toBe(questionHash(draft()));
    expect(stringify(locked)).toBe(stringify(draft()));
});
