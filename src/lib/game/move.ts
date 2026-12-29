/**
 * The Move card: the clock stands still while the hiders find another zone. The
 * seekers are told the old station, stay where they are and do not ask; what
 * they learned before says nothing about the new zone.
 */
import { disregardedStations, questions } from "@/lib/context";
import type { GameSize } from "@/lib/edition";
import { hider } from "@/lib/hider";
import { stageOf } from "@/lib/share/gameRoom";

import { pauseForMove } from "./clock";
import { openQuestion } from "./curses";
import { gameClock, gameNow, moves, writeRecords } from "./ledger";
import { type Moved, pauseAt, phaseOf } from "./model";

export const MOVE_MINUTES: Record<GameSize, number> = {
    small: 10,
    medium: 20,
    large: 60,
};

/** The move which is under way, as part of the clock. */
export const movingNow = (now = gameNow()) => {
    const pause = pauseAt(gameClock.get(), now);
    return pause?.kind === "move" ? pause : null;
};

/** Why the card cannot be played now; null when it can. */
export const moveProblem = (endgame: boolean, now = gameNow()) => {
    const clock = gameClock.get();
    if (!clock) return "The round has not started.";
    if (phaseOf(clock, now) !== "seeking") {
        return "Only once the seekers are looking for you.";
    }
    if (pauseAt(clock, now)) return "Not during a pause.";
    if (endgame) return "Not in the endgame.";
    if (openQuestion(now)) return "Answer the open question first.";
    if (!hider.get().station) return "Choose your station first.";
    return null;
};

/** Tells the seekers the old station and stops the clock. */
export const playMove = (minutes: number) => {
    const { station } = hider.get();
    const at = Math.round(gameNow());
    if (!station || !(minutes > 0) || !pauseForMove(at, minutes)) return false;
    const { name, lat, lng } = station;
    const id = at.toString(36);
    writeRecords(
        {
            [`q:moved-${id}`]: {
                id,
                at,
                minutes,
                from: { name, lat, lng },
            } satisfies Moved,
        },
        { soon: true },
    );
    return true;
};

/** The last move of this round. */
export const lastMove = () => {
    const from = gameClock.get()?.hidingFrom ?? 0;
    return moves.get().findLast((m) => m.at >= from);
};

/**
 * Questions of this map asked before the move and not switched off yet. Those
 * without a time are old only when the phone just learns of the move.
 */
export const oldAnswers = ({ at }: Moved, first: boolean) =>
    questions
        .get()
        .filter(
            (q) =>
                stageOf(q) !== "draft" &&
                !q.data.hidden &&
                ((q.data as { submittedAt?: number }).submittedAt ??
                    (first ? 0 : Infinity)) <= at,
        )
        .map((q) => q.key);

/**
 * They were about the old zone, so they no longer cut the map; the seekers can
 * switch one on again. The stations they ruled out by hand are open again too.
 */
export const forgetAnswers = (keys: number[]) => {
    questions.set(
        questions
            .get()
            .map((q) =>
                keys.includes(q.key)
                    ? ({ ...q, data: { ...q.data, hidden: true } } as typeof q)
                    : q,
            ),
    );
    if (disregardedStations.get().length) disregardedStations.set([]);
};

/** For hiders: the old zone is left, so none is chosen. */
export const leaveZone = ({ from }: Moved) => {
    const now = Math.round(gameNow());
    const old = hider.get();
    const { station } = old;
    // Another one was chosen already
    if (station && (station.lat !== from.lat || station.lng !== from.lng)) {
        return;
    }
    hider.set({
        ...old,
        station: null,
        spot: null,
        spotFixed: undefined,
        endgameStopped: false,
        endgameInside: {},
        endgameSpans: old.endgameSpans?.map((s) =>
            s.to === null ? { ...s, to: now } : s,
        ),
    });
};
