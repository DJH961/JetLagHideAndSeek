import { expect, it } from "vitest";

import { todoNow } from "@/lib/game/curseNow";
import { curseCard, draftOf } from "@/lib/game/curses";
import type { Curse } from "@/lib/game/model";

const curse = (id: string, more: Partial<Curse> = {}): Curse => ({
    ...draftOf(curseCard(id)!, "medium"),
    id,
    at: 0,
    until: null,
    ...more,
});

it("offers to do a curse only where there is something to do", () => {
    expect(todoNow(curse("water-weight"), 1)).toBe("do");
    expect(todoNow(curse("gambler-s-feet", { until: 60_000 }), 1)).toBe("do");
    expect(todoNow(curse("prosperous-home"), 1)).toBeNull();
    expect(todoNow(curse("drained-brain"), 1)).toBeNull();
    expect(todoNow(curse("water-weight", { doneAt: 1 }), 1)).toBeNull();
});

it("presses only for a guess which runs out", () => {
    const shot = { km: 8, guessMinutes: 5, freezeMinutes: 20 };
    const long = curse("long-shot", {
        until: 25 * 60_000,
        shot: shot as Curse["shot"],
    });
    expect(todoNow(long, 1)).toBe("guess");
    expect(todoNow(long, 6 * 60_000)).toBeNull();
});
