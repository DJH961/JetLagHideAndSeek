import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AREA_PACKS } from "@/lib/areas";
import { mapGeoLocation } from "@/lib/context";
import { loadAreaCards } from "@/lib/game/areaCards";
import {
    continueGame,
    cutRest,
    endGame,
    endWithoutRound,
    extendRest,
    pauseGame,
    restGame,
    resumeGame,
    setHouseRules,
    startHiding,
    stopRound,
    undoFound,
} from "@/lib/game/clock";
import {
    enterReply,
    gameClock,
    gameOver,
    records,
    reply,
    replyOf,
    results,
    writeRecords,
} from "@/lib/game/ledger";
import { curseChoice } from "@/lib/game/localCurses";
import { DEFAULT_RULES, type GameClock, pauseAt } from "@/lib/game/model";
import { isResting, stopForPause, stopForRest } from "@/lib/game/resting";

const MIN = 60_000;
const at = (time: string) =>
    vi.setSystemTime(Date.parse(`2026-12-29T${time}:00+01:00`));
const now = () => pauseAt(gameClock.get(), Date.now());
const kept = () => records.get()["q:game"] as GameClock;
const ask = () =>
    writeRecords({
        "q:ask-1": {
            key: 1,
            type: "photo",
            subject: "photo:tree",
            label: "A tree",
            at: Date.now(),
            minutes: 5,
            cost: 1,
        },
    });

beforeEach(() => {
    vi.useFakeTimers();
    at("10:00");
    setHouseRules({
        ...DEFAULT_RULES,
        rests: [{ from: "12:30", to: "13:15", zone: "Europe/Luxembourg" }],
    });
    startHiding({ minutes: 30, team: "A" });
});
afterEach(() => {
    writeRecords(
        Object.fromEntries(Object.keys(records.get()).map((k) => [k, null])),
    );
    vi.useRealTimers();
});

describe("pause and rest", () => {
    it("keep every answer back until the game goes on", () => {
        at("11:00");
        ask();
        for (const stop of [pauseGame, restGame]) {
            expect(stop()).toBe(true);
            reply(1, "answered");
            enterReply(1, { label: "x" } as never, "x");
            expect(replyOf(1)).toBeUndefined();
            expect(stopForPause()).toBe(true);
            expect(isResting()).toBe(stop === restGame);
            expect(stopForRest()).toBe(stop === restGame);
            expect(resumeGame()).toBe(true);
        }
        reply(1, "answered");
        expect(replyOf(1)?.outcome).toBe("answered");
    });

    it("starts and ends a planned rest without a record of it", () => {
        at("12:29");
        expect(now()).toBeUndefined();
        at("12:31");
        expect(now()?.kind).toBe("rest");
        ask();
        reply(1, "answered");
        expect(replyOf(1)).toBeUndefined();
        at("13:16");
        expect(now()).toBeUndefined();
        expect(kept().pauses).toEqual([]);
        // Nor does a pause by hand write the planned ones down
        pauseGame();
        expect(kept().pauses).toHaveLength(1);
    });

    it("makes a rest longer, ends it early and leaves one out", () => {
        at("13:00");
        expect(extendRest(15)).toBe(true);
        at("13:20");
        expect(isResting()).toBe(true);
        expect(extendRest(15)).toBe(true);
        at("13:40");
        expect(isResting()).toBe(true);
        expect(resumeGame()).toBe(true);
        vi.advanceTimersByTime(MIN);
        expect(isResting()).toBe(false);
        expect(extendRest(15)).toBe(false);
        const next = gameClock.get()!.pauses.find((p) => p.from > Date.now())!;
        cutRest(next.id!);
        vi.setSystemTime(next.from + MIN);
        expect(isResting()).toBe(false);
    });
});

describe("the end of the game", () => {
    it("can be taken back, and a new clock ends it", () => {
        endGame();
        expect(gameOver.get()).not.toBeNull();
        continueGame();
        expect(gameOver.get()).toBeNull();
        endGame();
        writeRecords({ "q:game": null });
        startHiding({ minutes: 30, team: "A" });
        expect(gameOver.get()).toBeNull();
    });

    it("counts a round which is stopped, and lets it go on", () => {
        at("11:00");
        expect(stopRound()).toBe(true);
        expect(kept().foundAt).toBe(Date.now());
        expect(kept().stoppedBy).toBe("");
        expect(undoFound()).toBe(true);
        expect(kept().foundAt).toBeNull();
        expect(kept().stoppedBy).toBeUndefined();
    });

    it("can come in the middle of a round, which is lost", () => {
        at("11:00");
        endWithoutRound();
        expect(gameClock.get()).toBeNull();
        expect(gameOver.get()).not.toBeNull();
        expect(results.get()).toEqual([]);
    });
});

describe("Luxembourg cards", () => {
    it("are all on for the country, and those switched off are gone", async () => {
        await loadAreaCards(AREA_PACKS);
        const old = mapGeoLocation.get();
        mapGeoLocation.set({
            ...old,
            geometry: { ...old.geometry, coordinates: [49.8, 6.1] },
            properties: {
                ...old.properties,
                extent: [50.18, 5.73, 49.44, 6.53],
            },
        } as never);
        const ids = () =>
            curseChoice
                .get()
                .filter((c) => c.set === "area")
                .map((c) => c.id);
        expect(ids()).toHaveLength(6);
        const off = ids()[1];
        setHouseRules({ ...DEFAULT_RULES, cardsOff: [off] });
        expect(ids()).toHaveLength(5);
        expect(ids()).not.toContain(off);
        mapGeoLocation.set(old);
    });
});
