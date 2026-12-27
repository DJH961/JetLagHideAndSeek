import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    addHidingTime,
    agreePenalty,
    defaultTeam,
    deleteResult,
    found,
    joinNames,
    pauseGame,
    proposePenalty,
    removePenalty,
    resultTimes,
    resumeGame,
    saveResult,
    startHiding,
    startSeekingNow,
    undoFound,
} from "@/lib/game/clock";
import {
    gameClock,
    penalties,
    results,
    writeRecords,
} from "@/lib/game/ledger";
import { phaseOf, seekingFrom } from "@/lib/game/model";
import { MINUTE } from "@/lib/game/rules";
import { hider } from "@/lib/hider";

const at = (minutes: number) => vi.setSystemTime(minutes * MINUTE);
const phase = () => phaseOf(gameClock.get(), Date.now());
const start = (minutes = 30) => startHiding({ minutes, team: "Ann" });

/** A radar question asked and, maybe, answered at these minutes. */
const question = (asked: number, answered?: number) =>
    writeRecords({
        "q:ask-1": {
            key: 1,
            type: "radius",
            subject: "radius:1kilometers",
            label: "Radar 1 km",
            at: asked * MINUTE,
            minutes: 5,
            cost: 1,
        },
        ...(answered !== undefined && {
            "q:reply-1": {
                key: 1,
                outcome: "answered",
                at: answered * MINUTE,
                revealAt: answered * MINUTE,
            },
        }),
    });

beforeEach(() => {
    vi.useFakeTimers();
    at(100);
});

afterEach(() => {
    writeRecords({
        "q:game": null,
        "q:ask-1": null,
        "q:reply-1": null,
        ...Object.fromEntries([
            ...penalties.get().map((p) => [`q:penalty-${p.id}`, null]),
            ...results.get().map((r) => [`q:result-${r.id}`, null]),
        ]),
    });
    hider.set({ ...hider.get(), enabled: false });
    vi.useRealTimers();
});

describe("the clock", () => {
    it("starts once, with the hiding time", () => {
        expect(start()).toBe(true);
        expect(phase()).toBe("hiding");
        at(101);
        expect(start()).toBe(false);
        expect(gameClock.get()!.hidingFrom).toBe(100 * MINUTE);
        expect(addHidingTime(10)).toBe(true);
        expect(seekingFrom(gameClock.get()!)).toBe(140 * MINUTE);
    });

    it("lets the seekers start early, also out of a pause", () => {
        start();
        at(105);
        pauseGame();
        at(108);
        expect(startSeekingNow()).toBe(true);
        expect(phase()).toBe("seeking");
        expect(gameClock.get()!.pauses[0].to).toBe(108 * MINUTE);
        expect(addHidingTime(10)).toBe(false);
    });

    it("moves the start by a pause in the hiding time", () => {
        start();
        at(110);
        pauseGame();
        expect(seekingFrom(gameClock.get()!)).toBe(Infinity);
        expect(found()).toBe(false);
        at(115);
        resumeGame();
        expect(seekingFrom(gameClock.get()!)).toBe(135 * MINUTE);
    });

    it("stops at found, and goes on when that is undone", () => {
        start();
        expect(found()).toBe(false);
        at(150);
        expect(found()).toBe(true);
        at(160);
        expect(resultTimes(gameClock.get()!, 0).hidden).toBe(20 * MINUTE);
        expect(undoFound()).toBe(true);
        expect(resultTimes(gameClock.get()!, 0).hidden).toBe(30 * MINUTE);
    });
});

describe("results", () => {
    it("counts bonuses, late answers and agreed deductions", () => {
        start();
        at(140);
        // Due at 145, sent at 148
        question(140, 148);
        proposePenalty({ askKey: 1, reason: "Wrong answer", minutes: 4 });
        // Not agreed by the hiders
        writeRecords({
            "q:penalty-open": {
                id: "open",
                minutes: 50,
                reason: "Other",
                at: 0,
                seekersAgree: true,
                hidersAgree: false,
            },
        });
        at(160);
        found();
        expect(saveResult({ bonusMinutes: 15 })).toBe(true);
        expect(results.get()[0]).toMatchObject({
            team: "Ann",
            hidden: 27 * MINUTE,
            bonus: 15 * MINUTE,
            penalty: 4 * MINUTE,
            total: 38 * MINUTE,
        });
    });

    it("saves one result per clock", () => {
        start();
        expect(saveResult({ bonusMinutes: 0 })).toBe(false);
        at(140);
        found();
        saveResult({ bonusMinutes: 0 });
        expect(saveResult({ bonusMinutes: 5 })).toBe(false);
        expect(undoFound()).toBe(false);
        expect(results.get()).toHaveLength(1);
        deleteResult(results.get()[0].id);
        expect(results.get()).toHaveLength(0);
    });

    it("needs the other side for a deduction of one side", () => {
        writeRecords({
            "q:penalty-x": {
                id: "x",
                minutes: 10,
                reason: "Other",
                at: 0,
                seekersAgree: true,
                hidersAgree: false,
            },
        });
        agreePenalty("x");
        expect(penalties.get()[0].hidersAgree).toBe(false);
        hider.set({ ...hider.get(), enabled: true });
        agreePenalty("x");
        expect(penalties.get()[0].hidersAgree).toBe(true);
        removePenalty("x");
        expect(penalties.get()).toHaveLength(0);
    });

    it("keeps the name a team had before", () => {
        expect(joinNames(["Ann", "Ben", "Cy"])).toBe("Ann, Ben and Cy");
        const hiders = [{ clientId: "1", name: "Ann" }];
        expect(defaultTeam(hiders, [])).toBe("Ann");
        const old = { team: "Foxes", names: ["Ann"] } as any;
        expect(defaultTeam(hiders, [old])).toBe("Foxes");
    });
});
