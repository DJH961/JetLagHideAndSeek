/**
 * What the players do with the game clock: start, pause, found, deductions and
 * results. Everything is written at once, as the others wait for it.
 */
import { hider } from "@/lib/hider";
import { players } from "@/lib/share/gameRoom";
import { roomName } from "@/lib/share/incoming";
import { room, startNewRound } from "@/lib/share/roomSession";
import { teamText } from "@/lib/team";

import { isKeptOpen, lostGains } from "./keepsakes";
import {
    asks,
    curses,
    gameClock,
    gameNow,
    gameOver,
    houseRules,
    penalties,
    replies,
    results,
    sizeNow,
    writeRecords,
} from "./ledger";
import {
    clockToKeep,
    type Curse,
    endOf,
    factorOf,
    gainMs,
    gainsOf,
    type GameClock,
    hidingTime,
    type HouseRules,
    isPaused,
    pauseAt,
    type Penalty,
    phaseOf,
    type RestCut,
    type Result,
    type Span,
} from "./model";
import { changeRests } from "./rests";
import { type AnswerTimes, MINUTE, QUESTION_MINUTES } from "./rules";

type Hider = GameClock["hiders"][number];

const soon = { soon: true };
const stamp = () => Math.round(gameNow());

/* Teams */

/** Who hides this round; without a room that is whoever holds the phone. */
export const hidersNow = (): Hider[] =>
    room.get()
        ? players
              .get()
              .filter((p) => p.role === "hider")
              .map(({ clientId, name }) => ({ clientId, name }))
        : [{ clientId: "me", name: roomName.get() }];

/** "Ann", "Ann and Ben", "Ann, Ben and Cy". */
export const joinNames = (names: string[]) => {
    const known = names.filter(Boolean);
    return known.length < 2
        ? (known[0] ?? "")
        : `${known.slice(0, -1).join(", ")} and ${known[known.length - 1]}`;
};

/** The team of hiders without names. */
export const NO_NAME = "Hiders";

/**
 * "Ann hides", "Team Blue hides", "Ann and Ben hide", "Hiders hide". Goes by the
 * words: a clock may have no list of hiders, and several can have one name.
 */
export const hidesText = (who: string) =>
    `${who} ${who === NO_NAME || / and | & |,/.test(who) ? "hide" : "hides"}`;

/** The hiders for a heading: a large team in a few words, a chosen name whole. */
export const hidersText = ({
    team,
    hiders,
}: Pick<GameClock, "team" | "hiders">) => {
    const names = hiders.map((h) => h.name).filter(Boolean);
    return team === joinNames(names) ? teamText(names) || team : team;
};

/** The name these hiders had before, so that their runs stay together. */
export const defaultTeam = (hiders: Hider[], before: Result[]) => {
    const names = hiders.map((h) => h.name).filter(Boolean);
    const same = before.findLast(
        (r) =>
            names.length > 0 &&
            r.names.length === names.length &&
            names.every((n) => r.names.includes(n)),
    );
    return same?.team ?? (joinNames(names) || NO_NAME);
};

/* The end of all rounds */

/** Everybody sees who won; `continueGame` takes it back. */
export const endGame = () =>
    writeRecords(
        { "q:over": { by: room.get()?.name ?? "", at: stamp() } },
        soon,
    );
export const continueGame = () => writeRecords({ "q:over": null }, soon);

/* Clock */

const writeClock = (clock: GameClock) =>
    writeRecords({ "q:game": clockToKeep(clock) }, soon);

const closed = (pauses: Span[], at: number) =>
    pauses.map((p) => (p.to === null ? { ...p, to: Math.max(p.from, at) } : p));

/** False when a clock runs already, such as one another phone just started. */
export const startHiding = ({
    minutes,
    team,
    hiders = hidersNow(),
}: {
    minutes: number;
    team: string;
    hiders?: Hider[];
}) => {
    if (gameClock.get()) return false;
    if (gameOver.get()) continueGame();
    writeClock({
        size: sizeNow.get(),
        hidingFrom: stamp(),
        hidingMinutes: minutes,
        plannedMinutes: minutes,
        seekFrom: null,
        foundAt: null,
        pauses: [],
        team: team.trim() || defaultTeam(hiders, results.get()),
        hiders,
    });
    return true;
};

export const startSeekingNow = () => {
    const clock = gameClock.get();
    const now = stamp();
    if (!clock || phaseOf(clock, now) !== "hiding") return false;
    writeClock({ ...clock, seekFrom: now, pauses: closed(clock.pauses, now) });
    return true;
};

export const addHidingTime = (minutes: number) => {
    const clock = gameClock.get();
    if (!clock || phaseOf(clock, gameNow()) !== "hiding") return false;
    writeClock({ ...clock, hidingMinutes: clock.hidingMinutes + minutes });
    return true;
};

const pause = (kind?: "rest") => {
    const clock = gameClock.get();
    const now = stamp();
    if (!clock || clock.foundAt !== null || isPaused(clock, now)) return false;
    const by = room.get()?.name;
    writeClock({
        ...clock,
        pauses: [
            ...clock.pauses,
            { from: now, to: null, ...(kind && { kind }), ...(by && { by }) },
        ],
    });
    return true;
};

/**
 * For the Move card: the clock stands still for so long, then goes on by
 * itself. False while it stands still already.
 */
export const pauseForMove = (at: number, minutes: number) => {
    const clock = gameClock.get();
    if (!clock || phaseOf(clock, at) !== "seeking" || isPaused(clock, at)) {
        return false;
    }
    const to = at + minutes * MINUTE;
    writeClock({
        ...clock,
        pauses: [...clock.pauses, { from: at, to, kind: "move" }],
    });
    return true;
};

/** Time stands still, and nothing is asked or answered. */
export const pauseGame = () => pause();
/** A pause in which nobody plans or looks things up either. */
export const restGame = () => pause("rest");

/** A planned rest which is on lasts longer, for everybody. */
export const extendRest = (minutes: number) => {
    const now = stamp();
    const rest = pauseAt(gameClock.get(), now);
    if (!rest?.planned) return false;
    writeRecords(
        {
            [`q:cut-${rest.id}`]: {
                id: rest.id!,
                at: now,
                by: room.get()?.name ?? "",
                to: rest.to! + minutes * MINUTE,
            } satisfies RestCut,
        },
        soon,
    );
    return true;
};

/** Leaves a planned rest out, or ends the one which is on. */
export const cutRest = (id: number) =>
    writeRecords(
        {
            [`q:cut-${id}`]: {
                id,
                at: stamp(),
                by: room.get()?.name ?? "",
            } satisfies RestCut,
        },
        soon,
    );

export const resumeGame = () => {
    const clock = gameClock.get();
    const now = stamp();
    if (!clock || !isPaused(clock, now)) return false;
    for (const p of clock.pauses) {
        if (p.planned && p.from <= now && now < p.to!) cutRest(p.id!);
    }
    const moving = clock.pauses.some(
        (p) => p.kind === "move" && p.from <= now && now < p.to!,
    );
    if (isPaused(clock) || moving) {
        writeClock({
            ...clock,
            pauses: closed(clock.pauses, now).map((p) =>
                p.kind === "move" && p.to! > now ? { ...p, to: now } : p,
            ),
        });
    }
    return true;
};

/** `at` is when "Found" was tapped, before it was confirmed. */
export const found = (at = stamp()) => {
    const clock = gameClock.get();
    if (!clock || phaseOf(clock, at) !== "seeking") return false;
    writeClock({ ...clock, foundAt: at, pauses: closed(clock.pauses, at) });
    return true;
};

/** The round counts until now, though nobody was found. */
export const stopRound = () => {
    const clock = gameClock.get();
    const at = stamp();
    if (!clock || phaseOf(clock, at) !== "seeking") return false;
    writeClock({
        ...clock,
        foundAt: at,
        stoppedBy: room.get()?.name ?? "",
        pauses: closed(clock.pauses, at),
    });
    return true;
};

/** Out of a running round and of the whole game; the round is lost. */
export const endWithoutRound = () => {
    startNewRound();
    writeRecords({ "q:game": null });
    endGame();
};

/* Results */

/** One result per started clock, however many phones save it. */
export const resultId = (clock: GameClock) => String(clock.hidingFrom);

export const savedResult = (clock: GameClock | null, all: Result[]) =>
    clock ? all.find((r) => r.id === resultId(clock)) : undefined;

export const undoFound = () => {
    const clock = gameClock.get();
    if (!clock || clock.foundAt === null) return false;
    if (savedResult(clock, results.get())) return false;
    writeClock({ ...clock, foundAt: null, stoppedBy: undefined });
    return true;
};

/** By how much time bonus cards counted when the hiders were found. */
export const factorAt = (all: Curse[], at: number, pauses: Span[] = []) =>
    factorOf(
        all.filter(
            (c) =>
                c.at <= at &&
                (c.liftedAt === undefined || c.liftedAt > at) &&
                at < endOf(c, pauses),
        ),
        "bonusFactor",
    );

/**
 * What percentage cards give: of the hiding time alone, never of other bonuses
 * or gains. They add up, and Tiny Home leaves them as they are.
 */
export const shareOf = (hidden: number, percent = 0) =>
    Math.round((hidden * Math.max(0, percent)) / 100);

/** The times of the round with these bonus minutes, as they would be saved. */
export const resultTimes = (
    clock: GameClock,
    bonusMinutes: number,
    percent = 0,
) => {
    const { hidden, late, penalty } = hidingTime(
        clock,
        asks.get(),
        replies.get(),
        penalties.get(),
        gameNow(),
        houseRules.get(),
    );
    const factor = factorAt(
        curses.get(),
        clock.foundAt ?? gameNow(),
        clock.pauses,
    );
    const gains = [...gainsOf(penalties.get()), ...lostGains(clock)];
    const share = shareOf(hidden, percent);
    const bonus =
        Math.round(Math.max(0, bonusMinutes) * factor * MINUTE) +
        share +
        gainMs(gains);
    return {
        share,
        factor,
        hidden,
        late,
        penalty,
        bonus,
        gains,
        total: Math.max(0, hidden + bonus - penalty),
    };
};

export const saveResult = ({
    bonusMinutes,
    percent = 0,
}: {
    bonusMinutes: number;
    percent?: number;
}) => {
    const clock = gameClock.get();
    if (!clock || clock.foundAt === null) return false;
    if (savedResult(clock, results.get()) || isKeptOpen(clock)) return false;
    const id = resultId(clock);
    const { hidden, bonus, gains, factor, penalty, total } = resultTimes(
        clock,
        bonusMinutes,
        percent,
    );
    writeRecords(
        {
            [`q:result-${id}`]: {
                id,
                team: clock.team,
                names: clock.hiders.map((h) => h.name).filter(Boolean),
                total,
                hidden,
                bonus,
                ...(factor !== 1 && { factor }),
                ...(percent > 0 && { percent }),
                ...(gains.length > 0 && { gains }),
                penalty,
                at: stamp(),
            } satisfies Result,
        },
        soon,
    );
    return true;
};

/** Only this result changes; the others stay as they are. */
export const correctBonus = (
    id: string,
    bonusMinutes: number,
    percent?: number,
) => {
    const old = results.get().find((r) => r.id === id);
    if (!old) return;
    const share = percent ?? old.percent ?? 0;
    const bonus =
        Math.round(Math.max(0, bonusMinutes) * (old.factor ?? 1) * MINUTE) +
        shareOf(old.hidden, share) +
        gainMs(old.gains);
    const total = Math.max(0, old.hidden + bonus - old.penalty);
    writeRecords(
        {
            [`q:result-${id}`]: {
                ...old,
                bonus,
                total,
                percent: share > 0 ? share : undefined,
            },
        },
        soon,
    );
};

export const deleteResult = (id: string) =>
    writeRecords({ [`q:result-${id}`]: null }, soon);

/* Deductions */

export type Side = "seekers" | "hiders";

export const mySide = (hiding = hider.get().enabled): Side =>
    hiding ? "hiders" : "seekers";

export const agreedBy = (penalty: Penalty, side: Side) =>
    side === "hiders" ? penalty.hidersAgree : penalty.seekersAgree;

export const isAgreed = (penalty: Penalty) =>
    penalty.seekersAgree && penalty.hidersAgree;

const writePenalty = (penalty: Penalty) =>
    writeRecords({ [`q:penalty-${penalty.id}`]: penalty }, soon);

/**
 * My side has agreed by proposing. Without a room everybody looks at the same
 * phone, so it counts at once. The same reason for the same question is one
 * deduction, also when both sides report it.
 */
export const proposePenalty = ({
    askKey,
    reason,
    minutes,
}: {
    askKey?: number;
    reason: string;
    minutes: number;
}) => {
    const slug = reason.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const id = `${askKey ?? stamp()}-${slug}`;
    const old = penalties.get().find((p) => p.id === id);
    if (old) {
        agreePenalty(id);
        return;
    }
    const alone = !room.get();
    const side = mySide();
    writePenalty({
        id,
        minutes,
        reason,
        askKey,
        at: stamp(),
        seekersAgree: alone || side === "seekers",
        hidersAgree: alone || side === "hiders",
    });
};

export const agreePenalty = (id: string) => {
    const old = penalties.get().find((p) => p.id === id);
    if (!old) return;
    writePenalty({
        ...old,
        [mySide() === "hiders" ? "hidersAgree" : "seekersAgree"]: true,
    });
};

export const removePenalty = (id: string) =>
    writeRecords({ [`q:penalty-${id}`]: null }, soon);

export const setHouseRules = (rules: HouseRules) => {
    const old = houseRules.get();
    const same = JSON.stringify(rules.rests) === JSON.stringify(old.rests);
    writeRecords(
        {
            "q:rules": same
                ? rules
                : {
                      ...rules,
                      ...changeRests(
                          old,
                          rules.rests,
                          gameClock.get(),
                          stamp(),
                      ),
                  },
        },
        soon,
    );
};

/** Read fresh, as others in the room may change the other rules meanwhile. */
export const changeHouseRules = (change: Partial<HouseRules>) =>
    setHouseRules({ ...houseRules.get(), ...change });

/** For new questions only: what was asked keeps the time it had. */
export const setAnswerTimes = (times: AnswerTimes) => {
    const rules = houseRules.get();
    const next = { ...rules, ...times };
    const was = rules.minutes ?? QUESTION_MINUTES;
    if ((next.minutes ?? QUESTION_MINUTES) !== was) {
        next.minutesBefore = [
            ...(rules.minutesBefore ?? []),
            { until: stamp(), minutes: was },
        ].slice(-100);
    }
    setHouseRules(next);
};
