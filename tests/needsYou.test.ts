import { beforeEach, describe, expect, it, vi } from "vitest";

import { needsYou, seeCheck } from "@/lib/game/needsYou";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import { room } from "@/lib/share/roomSession";

vi.mock("@/maps/api", () => ({}));

const start = 1_700_000_000_000;
const hides = (enabled: boolean) => hider.set({ ...INITIAL_HIDER, enabled });
/** The room, with these records. */
const set = (all: Record<string, unknown>) =>
    room.set({
        id: "r",
        key: "k",
        clientId: "me",
        name: "Ann",
        joinedAt: start,
        state: {
            clientId: "me",
            rev: 1,
            clockOffset: 0,
            records: Object.fromEntries(
                Object.entries(all).map(([key, value]) => [
                    key,
                    { value, updatedAt: start, clientId: "other" },
                ]),
            ),
        },
    } as never);

const clock = {
    "q:game": { hidingFrom: start, seekFrom: start + 1, team: "Hal" },
};
const penalty = {
    id: "p",
    minutes: 10,
    reason: "Wrong answer",
    at: start,
    seekersAgree: true,
    hidersAgree: false,
};

beforeEach(() => {
    set({});
    hides(false);
});

describe("what waits in the Game tab", () => {
    it("is nothing at first", () => {
        expect(needsYou.get().count).toBe(0);
    });

    it("asks only the side which has not agreed to a deduction", () => {
        set({ ...clock, "q:penalty-p": penalty });
        expect(needsYou.get().count).toBe(0);
        hides(true);
        expect(needsYou.get().penalties).toHaveLength(1);
        expect(needsYou.get().count).toBe(1);
    });

    it("counts open requests of the other side only", () => {
        const request = { id: "a", by: "hiders", at: start, state: "open" };
        set({
            ...clock,
            "q:request-a": request,
            "q:request-b": { ...request, id: "b", by: "seekers" },
            "q:request-c": { ...request, id: "c", state: "declined" },
        });
        expect(needsYou.get().requests.map((r) => r.id)).toEqual(["a"]);
    });

    it("shows corrected answers until they were looked at", () => {
        set({
            ...clock,
            "q:check-result": {
                requestId: null,
                at: start,
                answers: [
                    { key: 1, status: "corrected" },
                    { key: 2, status: "checked" },
                ],
            },
        });
        expect(needsYou.get().corrected).toBe(1);
        seeCheck();
        expect(needsYou.get().count).toBe(0);
    });
});
