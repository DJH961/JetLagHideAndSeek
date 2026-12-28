import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { gameSize } from "@/lib/edition";
import {
    correctBonus,
    found,
    pauseGame,
    resultTimes,
    resumeGame,
    saveResult,
    startHiding,
    startSeekingNow,
} from "@/lib/game/clock";
import {
    gameClock,
    penalties,
    records,
    results,
    writeRecords,
} from "@/lib/game/ledger";
import { MINUTE } from "@/lib/game/rules";
import { layTrap, springTrap, traps, trapWorth } from "@/lib/game/traps";

const at = (minutes: number) => vi.setSystemTime(minutes * MINUTE);
const station = { id: "n1", name: "Gare", lat: 49.6, lng: 6.13 };
const worth = () => trapWorth(traps.get()[0], Date.now()).minutes;

const seek = () => {
    startHiding({ minutes: 1, team: "Ann" });
    startSeekingNow();
};

beforeEach(() => {
    vi.useFakeTimers();
    at(100);
});

afterEach(() => {
    writeRecords(
        Object.fromEntries(Object.keys(records.get()).map((k) => [k, null])),
    );
    gameSize.set("medium");
    vi.useRealTimers();
});

describe("time traps", () => {
    it.each([
        ["small", 4, 15],
        ["medium", 6, 30],
        ["large", 10, 60],
    ] as const)("grow in full steps, %s", (size, grow, every) => {
        gameSize.set(size);
        seek();
        layTrap(station);
        expect(worth()).toBe(0);
        at(100 + every - 1);
        expect(worth()).toBe(0);
        at(100 + every);
        expect(worth()).toBe(grow);
        at(100 + 10 * every);
        expect(worth()).toBe(10 * grow);
    });

    it("stands still in a pause and counts once", () => {
        gameSize.set("medium");
        seek();
        const id = layTrap(station);
        at(120);
        pauseGame();
        at(180);
        resumeGame();
        at(189);
        expect(worth()).toBe(0);
        at(191);
        expect(trapWorth(traps.get()[0], Date.now())).toMatchObject({
            minutes: 6,
            next: 12,
            nextIn: 29 * MINUTE,
        });
        springTrap(id);
        at(250);
        springTrap(id);
        expect(penalties.get()).toHaveLength(1);
        expect(traps.get()[0].gained).toBe(6);
        expect(worth()).toBe(6);
    });

    it("is gone without an entry when it is worth nothing", () => {
        seek();
        springTrap(layTrap(station));
        expect(traps.get()).toEqual([]);
        expect(penalties.get()).toEqual([]);
    });
});

describe("percentage bonuses", () => {
    it("are of the hiding time alone and add up", () => {
        gameSize.set("medium");
        seek();
        const id = layTrap(station);
        at(130);
        springTrap(id);
        at(200);
        found();
        const times = resultTimes(gameClock.get()!, 10, 15);
        expect(times.hidden).toBe(100 * MINUTE);
        expect(times.share).toBe(15 * MINUTE);
        // 15 from the share, 10 on cards, 6 from the trap
        expect(times.bonus).toBe(31 * MINUTE);
        expect(times.total).toBe(131 * MINUTE);

        saveResult({ bonusMinutes: 10, percent: 15 });
        expect(results.get()[0]).toMatchObject({
            percent: 15,
            total: 131 * MINUTE,
        });
        correctBonus(results.get()[0].id, 20);
        expect(results.get()[0].total).toBe(141 * MINUTE);
        correctBonus(results.get()[0].id, 20, 0);
        expect(results.get()[0].percent).toBeUndefined();
        expect(results.get()[0].total).toBe(126 * MINUTE);
    });

    it("leave old results as they were", () => {
        seek();
        at(160);
        found();
        saveResult({ bonusMinutes: 5 });
        correctBonus(results.get()[0].id, 7);
        expect(results.get()[0].total).toBe(67 * MINUTE);
    });
});
