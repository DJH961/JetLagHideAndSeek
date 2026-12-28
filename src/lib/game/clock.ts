/**
 * What the players do with the game clock: start, pause, found, deductions and
 * results. Everything is written at once, as the others wait for it.
 */
import { hider } from "@/lib/hider";
import { players } from "@/lib/share/gameRoom";
import { roomName } from "@/lib/share/incoming";
import { room } from "@/lib/share/roomSession";

import {
    asks,
    curses,
    gameClock,
    gameNow,
    houseRules,
    penalties,
    replies,
    results,
    sizeNow,
    writeRecords,
} from "./ledger";
import {
    type Curse,
    endOf,
    factorOf,
    gainMs,
    gainsOf,
    type GameClock,
    hidingTime,
    type HouseRules,
    isPaused,
    type Penalty,
    phaseOf,
    type Result,
    type Span,
} from "./model";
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
const NO_NAME = "Hiders";

/** "Ann hides", "Ann and Ben hide", "Hiders hide" for one without a name. */
export const hidesText = (who: string, hiders: Hider[]) =>
    `${who} ${hiders.length === 1 && who !== NO_NAME ? "hides" : "hide"}`;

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

/* Clock */

const writeClock = (clock: GameClock) =>
    writeRecords({ "q:game": clock }, soon);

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

export const pauseGame = () => {
    const clock = gameClock.get();
    if (!clock || clock.foundAt !== null || isPaused(clock)) return false;
    writeClock({
        ...clock,
        pauses: [...clock.pauses, { from: stamp(), to: null }],
    });
    return true;
};

export const resumeGame = () => {
    const clock = gameClock.get();
    if (!clock || !isPaused(clock)) return false;
    writeClock({ ...clock, pauses: closed(clock.pauses, stamp()) });
    return true;
};

/** `at` is when "Found" was tapped, before it was confirmed. */
export const found = (at = stamp()) => {
    const clock = gameClock.get();
    if (!clock || phaseOf(clock, at) !== "seeking") return false;
    writeClock({ ...clock, foundAt: at, pauses: closed(clock.pauses, at) });
    return true;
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
    writeClock({ ...clock, foundAt: null });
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
    const gains = gainsOf(penalties.get());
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
    if (savedResult(clock, results.get())) return false;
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

export const setHouseRules = (rules: HouseRules) =>
    writeRecords({ "q:rules": rules }, soon);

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
