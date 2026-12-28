import { describe, expect, it } from "vitest";

import {
    curseCard,
    curseLineOf,
    CURSES,
    draftOf,
    isLasting,
} from "@/lib/game/curses";
import type { Curse } from "@/lib/game/model";

const MINUTE = 60_000;
const curse = (id: string, more: Partial<Curse> = {}): Curse => {
    const found = curseCard(id)!;
    const { minutes, ...draft } = draftOf(found, "medium");
    return {
        ...draft,
        id,
        at: 0,
        until: minutes === null ? null : minutes * MINUTE,
        questions: found.questions,
        ...more,
    };
};

describe("curses for the rest of the round", () => {
    it("are those with nothing to do, wait for or count", () => {
        for (const id of [
            "prosperous-home",
            "tiny-home",
            "urban-explorer",
            "drained-brain",
        ]) {
            expect([id, isLasting(curse(id))]).toEqual([id, true]);
        }
        for (const id of [
            "right-turn",
            "bridge-troll",
            "u-turn",
            "void",
            "water-weight",
        ]) {
            expect([id, isLasting(curse(id))]).toEqual([id, false]);
        }
        expect(CURSES.some((c) => c.blocks && isLasting(curse(c.id)))).toBe(
            false,
        );
    });

    it("include what is only carried on", () => {
        const freed = { blocks: false, freedAt: 5 };
        expect(isLasting(curse("water-weight", freed))).toBe(true);
    });
});

describe("the line of the running curses", () => {
    const home = curse("prosperous-home");
    const troll = curse("bridge-troll");
    const turn = curse("right-turn");
    const feet = curse("gambler-s-feet", { until: 5 * MINUTE });

    it("keeps the time which ends first, whatever else is on", () => {
        expect(curseLineOf([home, turn]).lead).toBe(turn);
        expect(curseLineOf([troll, turn, home]).lead).toBe(turn);
        expect(curseLineOf([troll, turn, home, feet]).lead).toBe(feet);
    });

    it("goes by the end with pauses counted in", () => {
        // Begun after the pause, so it is not made longer by it
        const late = curse("right-turn", {
            at: 20 * MINUTE,
            until: 26 * MINUTE,
        });
        const early = curse("gambler-s-feet", { until: 25 * MINUTE });
        const pauses = [{ from: 5 * MINUTE, to: 15 * MINUTE }];
        expect(curseLineOf([late, early]).lead).toBe(early);
        expect(curseLineOf([late, early], pauses).lead).toBe(late);
    });

    it("names the only one, and counts several without a time", () => {
        expect(curseLineOf([home, troll]).lead).toBe(troll);
        expect(curseLineOf([troll, curse("cairn")]).lead).toBeUndefined();
        expect(curseLineOf([home]).urgent).toEqual([]);
    });
});
