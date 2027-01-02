import { beforeEach, describe, expect, it, vi } from "vitest";

import { gameParts, steadyParts } from "@/lib/gameTab";
import { shareLocation } from "@/lib/share/gameRoom";
import { roomName } from "@/lib/share/incoming";
import {
    choose,
    forgetChoice,
    missingChoice,
    roomChoice,
} from "@/lib/share/roomChoice";

vi.mock("@/maps/api", () => ({}));

const parts = (more: Partial<Parameters<typeof gameParts>[0]> = {}) =>
    Object.entries(
        gameParts({
            inRoom: false,
            clock: false,
            hiding: false,
            answers: 0,
            results: 0,
            notes: 0,
            questions: 0,
            over: false,
            ...more,
        }),
    )
        .filter(([, shown]) => shown)
        .map(([name]) => name);

describe("the first screen of the Game tab", () => {
    it("only asks how to play when there is nothing yet", () => {
        // With the set-up, which needs no round
        expect(parts()).toEqual(["ask", "setup"]);
        // Something to clear, or to look at
        expect(parts({ questions: 2 })).toEqual(["ask", "setup", "end"]);
        expect(parts({ results: 1 })).toEqual([
            "ask",
            "results",
            "setup",
            "end",
        ]);
    });

    it("leaves out what is empty in a round without a room", () => {
        expect(parts({ clock: true })).toEqual(["setup", "together", "end"]);
        // A seeker has nobody to ask for a check
        expect(parts({ clock: true, answers: 1 })).not.toContain("check");
        expect(parts({ clock: true, answers: 1, hiding: true })).toContain(
            "check",
        );
        // From the room they left
        expect(parts({ clock: true, notes: 1 })).toContain("notes");
    });

    it("has everything in a room which has everything", () => {
        const more = { answers: 1, results: 1, notes: 1 };
        expect(parts({ inRoom: true, clock: true, ...more })).toEqual([
            "check",
            "results",
            "notes",
            "setup",
            "end",
            "leave",
        ]);
    });

    it("can always be left, with nothing empty next to it", () => {
        expect(parts({ inRoom: true })).toEqual(["setup", "leave"]);
        expect(parts({ inRoom: true, clock: true })).toEqual([
            "setup",
            "end",
            "leave",
        ]);
    });

    it("does not move while somebody looks", () => {
        const base = {
            inRoom: true,
            clock: true,
            hiding: false,
            answers: 0,
            results: 0,
            notes: 0,
            questions: 0,
            over: false,
        };
        const before = gameParts(base);
        const after = gameParts({ ...base, answers: 1, notes: 1 });
        expect(steadyParts(before, { ...before }, false)).toBe(before);
        expect(steadyParts(before, after, true)).toBe(before);
        expect(steadyParts(before, after, false)).toBe(after);
        // The round itself is another screen
        const saved = gameParts({ ...base, answers: 1, results: 1 });
        expect(steadyParts(before, saved, true)).toBe(saved);
        // The way out keeps its place, only its name changes
        const idle = gameParts({ ...base, clock: false });
        const asked = gameParts({
            ...base,
            clock: false,
            questions: 1,
            answers: 1,
        });
        expect(steadyParts(idle, asked, true)).toEqual({ ...idle, end: true });
    });
});

describe("what is filled in for a room", () => {
    beforeEach(() => {
        forgetChoice();
        roomName.set("");
    });

    it("says what is missing, one after the other", () => {
        expect(missingChoice(roomChoice.get())).toBe("name");
        choose({ name: "  " });
        expect(missingChoice(roomChoice.get())).toBe("name");
        choose({ name: "Ann" });
        expect(missingChoice(roomChoice.get())).toBe("role");
        choose({ role: "hider" });
        expect(missingChoice(roomChoice.get())).toBeNull();
    });

    it("knows the last name, but never the role", () => {
        choose({ name: "Ann", role: "seeker", share: false });
        roomName.set("Ann");
        forgetChoice();
        expect(roomChoice.get()).toEqual({
            name: "Ann",
            role: null,
            share: shareLocation.get(),
        });
        // An emptied field stays empty
        choose({ name: "" });
        expect(roomChoice.get().name).toBe("");
    });
});
