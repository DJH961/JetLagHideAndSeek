import { describe, expect, it } from "vitest";

import {
    type Ask,
    askedInRound,
    bestResults,
    blockedBy,
    cardsFor,
    deadlineOf,
    type GameClock,
    hidingTime,
    isVetoed,
    phaseOf,
    type Reply,
    sentPhotos,
    timesAsked,
} from "@/lib/game/model";
import { MINUTE } from "@/lib/game/rules";

const clock = (patch: Partial<GameClock> = {}): GameClock => ({
    size: "medium",
    hidingFrom: 0,
    hidingMinutes: 60,
    seekFrom: null,
    foundAt: null,
    pauses: [],
    team: "Hana",
    hiders: [],
    ...patch,
});
const ask = (key: number, at: number, patch: Partial<Ask> = {}): Ask => ({
    key,
    type: "radius",
    subject: "radius:1kilometers",
    label: "Radar 1 km",
    at: at * MINUTE,
    minutes: 5,
    cost: 1,
    ...patch,
});
const reply = (key: number, at: number, patch: Partial<Reply> = {}): Reply => ({
    key,
    outcome: "answered",
    at: at * MINUTE,
    revealAt: at * MINUTE,
    ...patch,
});

describe("the game clock", () => {
    it("goes from hiding to seeking to found", () => {
        expect(phaseOf(null, 5)).toBe("none");
        expect(phaseOf(clock(), 59 * MINUTE)).toBe("hiding");
        expect(phaseOf(clock(), 60 * MINUTE)).toBe("seeking");
        expect(phaseOf(clock({ foundAt: 70 }), 80 * MINUTE)).toBe("found");
        // The hider was ready early
        expect(phaseOf(clock({ seekFrom: 10 }), 20)).toBe("seeking");
    });

    it("stands still while paused, also during the hiding time", () => {
        const paused = clock({
            pauses: [{ from: 10 * MINUTE, to: 25 * MINUTE }],
        });
        expect(phaseOf(paused, 74 * MINUTE)).toBe("hiding");
        expect(phaseOf(paused, 75 * MINUTE)).toBe("seeking");
        const open = clock({ pauses: [{ from: 10 * MINUTE, to: null }] });
        expect(phaseOf(open, 500 * MINUTE)).toBe("hiding");
        expect(hidingTime(open, [], [], [], 500 * MINUTE).total).toBe(0);
    });

    it("moves a deadline by the pause after it was asked", () => {
        const paused = clock({
            pauses: [
                { from: 60 * MINUTE, to: 70 * MINUTE },
                { from: 102 * MINUTE, to: 104 * MINUTE },
            ],
        });
        expect(deadlineOf(ask(1, 100), paused)).toBe(107 * MINUTE);
    });

    it("stops for a late answer until it is sent", () => {
        const time = (at?: number) =>
            hidingTime(
                clock(),
                [ask(1, 100)],
                at ? [reply(1, at)] : [],
                [],
                120 * MINUTE,
            );
        expect(time(104).hidden).toBe(60 * MINUTE);
        // Three minutes late
        expect(time(108)).toMatchObject({
            hidden: 57 * MINUTE,
            late: 3 * MINUTE,
        });
        expect(time().hidden).toBe(45 * MINUTE);
    });

    it("counts a time lost for two reasons once", () => {
        const both = clock({
            pauses: [{ from: 110 * MINUTE, to: 115 * MINUTE }],
        });
        const { hidden, late } = hidingTime(
            both,
            [ask(1, 100)],
            [reply(1, 120)],
            [],
            130 * MINUTE,
        );
        // 70 minutes, minus 15 late ones of which 5 were a pause
        expect(hidden).toBe(55 * MINUTE);
        expect(late).toBe(10 * MINUTE);
    });

    it("deducts penalties only when both sides agree", () => {
        const penalty = {
            id: "a",
            minutes: 10,
            reason: "Photo",
            at: 0,
            seekersAgree: true,
            hidersAgree: false,
        };
        const total = (p: typeof penalty) =>
            hidingTime(clock(), [], [], [p], 90 * MINUTE).total;
        expect(total(penalty)).toBe(30 * MINUTE);
        expect(total({ ...penalty, hidersAgree: true })).toBe(20 * MINUTE);
    });
});

describe("the photo gallery", () => {
    it("shows revealed photos only, newest first", () => {
        const photo = (id: string) => ({ id, key: "k", width: 3, height: 4 });
        const asked = [1, 2, 3, 4].map((key) =>
            ask(key, key, { type: "photo", subject: "photo:tree" }),
        );
        const replies = [
            reply(1, 10, { revealAt: 10, photos: [photo("a"), photo("b")] }),
            reply(2, 20, { revealAt: 20, photos: [photo("c")] }),
            reply(3, 20, { revealAt: 500, photos: [photo("held")] }),
            reply(4, 20, { revealAt: 20, outcome: "cannot" }),
        ];
        const ids = (now: number) =>
            sentPhotos(asked, replies, now).map((x) => x.photo.id);
        expect(ids(100)).toEqual(["c", "a", "b"]);
        expect(ids(500)).toEqual(["held", "c", "a", "b"]);
    });
});

describe("asking", () => {
    const base = { clock: null, asks: [], replies: [], hold: null };

    it("is possible without a clock", () => {
        expect(blockedBy(base, 0)).toBeNull();
    });

    it("waits for hiding time, curse, pause and the open question", () => {
        expect(blockedBy({ ...base, clock: clock() }, 5)).toEqual({
            why: "hiding",
            until: 60 * MINUTE,
        });
        const hold = { from: 0, until: 10, label: "Curse" };
        expect(blockedBy({ ...base, hold }, 9)?.why).toBe("hold");
        expect(blockedBy({ ...base, hold }, 10)).toBeNull();
        const endless = { ...hold, until: null };
        expect(blockedBy({ ...base, hold: endless }, 1e12)?.why).toBe("hold");
        expect(blockedBy({ ...base, asks: [ask(1, 1)] }, 1e6)?.why).toBe(
            "waiting",
        );
    });

    it("ignores what was asked before the round", () => {
        const round = clock({ hidingFrom: 50 * MINUTE });
        const now = 120 * MINUTE;
        expect(
            blockedBy({ ...base, clock: round, asks: [ask(1, 1)] }, now),
        ).toBeNull();
        expect(hidingTime(round, [ask(1, 1)], [], [], now).hidden).toBe(
            10 * MINUTE,
        );
    });

    it("does not tell that an answer is held back", () => {
        const held = {
            ...base,
            asks: [ask(1, 1)],
            replies: [reply(1, 2, { revealAt: 6 * MINUTE })],
        };
        expect(blockedBy(held, 5 * MINUTE)?.why).toBe("waiting");
        expect(blockedBy(held, 6 * MINUTE)).toBeNull();
    });

    it("counts repeats, but not a randomized question", () => {
        const asked = [ask(1, 1), ask(2, 2)];
        expect(timesAsked("radius:1kilometers", asked, [])).toBe(2);
        const randomized = [reply(1, 2, { outcome: "randomize" })];
        expect(timesAsked("radius:1kilometers", asked, randomized)).toBe(1);
    });

    it("counts for the end screen what was asked, not what was replaced", () => {
        const asked = [ask(1, 1), ask(2, 61), ask(3, 62), ask(4, 63)];
        const sent = [
            reply(2, 62, { outcome: "randomize" }),
            reply(3, 62, { outcome: "veto" }),
        ];
        const round = clock({ hidingFrom: 5 * MINUTE });
        expect(askedInRound(asked, sent, round)).toBe(2);
    });

    it("blocks a vetoed question only under the harder rule", () => {
        const veto = [reply(1, 2, { outcome: "veto" })];
        const check = (rule: "block" | "again") =>
            isVetoed("radius:1kilometers", [ask(1, 1)], veto, { veto: rule });
        expect(check("block")).toBe(true);
        expect(check("again")).toBe(false);
    });

    it("gives cards for an answer in time, more often for a repeat", () => {
        const asked = ask(1, 100, { cost: 2 });
        const cards = (r: Reply) =>
            cardsFor(asked, r, null, 0, { veto: "block", noCards: true });
        expect(cards(reply(1, 104))).toEqual({ draw: 2, keep: 1, times: 2 });
        expect(cards(reply(1, 106))).toBeNull();
        expect(cards(reply(1, 101, { outcome: "veto" }))).toBeNull();
        expect(cards(reply(1, 101, { outcome: "cannot" }))).not.toBeNull();
    });
});

it("ranks the best run of each team", () => {
    const run = (team: string, total: number) => ({
        id: `${team}${total}`,
        team,
        names: [team],
        total,
        hidden: total,
        bonus: 0,
        penalty: 0,
        at: 0,
    });
    const best = bestResults([run("A", 5), run("B", 7), run("A", 9)]);
    expect(best.map((r) => [r.team, r.total])).toEqual([
        ["A", 9],
        ["B", 7],
    ]);
});
