// Switching role on one phone, and the set-up without a round.
import type { WritableAtom } from "nanostores";
import { describe, expect, it, vi } from "vitest";

const { stores } = vi.hoisted(() => ({
    stores: {} as Record<string, WritableAtom<any>>,
}));
vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return {
        persistentAtom: (name: string, initial: unknown) =>
            (stores[name] = atom(initial)),
    };
});
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));
vi.mock("@/maps/api", () => ({}));

import { addQuestion, questions } from "@/lib/context";
import { switchLoses } from "@/lib/game/clearing";
import { startHiding } from "@/lib/game/clock";
import { newRound } from "@/lib/game/flow";
import {
    gameClock,
    houseRules,
    isLocked,
    startLedger,
} from "@/lib/game/ledger";
import { requestRules, requestSetup } from "@/lib/game/requests";

vi.stubGlobal("document", { addEventListener() {}, removeEventListener() {} });
startLedger();

describe("switching role on one phone", () => {
    it("asks only with something to lose, and starting fresh clears it", () => {
        switchLoses.listen(() => {});
        expect(switchLoses.get()).toBe(false);
        addQuestion({ id: "radius", key: 1, data: { lat: 49, lng: 6 } } as any);
        expect(switchLoses.get()).toBe(true);
        newRound();
        expect(questions.get()).toEqual([]);
        startHiding({ minutes: 30, team: "x" });
        expect(switchLoses.get()).toBe(true);
        newRound();
        expect(gameClock.get()).toBeNull();
        expect(switchLoses.get()).toBe(false);
    });
});

describe("the set-up without a room and a round", () => {
    it("changes rules at once, and a new round keeps them", () => {
        isLocked.listen(() => {});
        expect(requestRules({ paste: true }, "Paste")).toBe("changed");
        expect(requestSetup({}, "Nothing")).toBe("changed");
        newRound();
        expect(houseRules.get().paste).toBe(true);
    });
});
