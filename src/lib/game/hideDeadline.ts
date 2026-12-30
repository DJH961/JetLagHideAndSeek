/**
 * The end of the hiding time, or of the Move card's new one, and how urgent it
 * is to have a station by then. Only by the clock of the round.
 */
import { computed } from "nanostores";

import { hider } from "@/lib/hider";
import { room } from "@/lib/share/roomSession";

import { gameClock, gameNow, second } from "./ledger";
import {
    after,
    type GameClock,
    isPaused,
    overlap,
    seekingFrom,
    timeLeft,
} from "./model";

const MINUTE = 60_000;

/** Before the end; all of it with this much time, less with a shorter one. */
const FULL_MS = 30 * MINUTE;
export const SOON_MS = 10 * MINUTE;
export const POPUP_MS = 5 * MINUTE;
export const MUST_MS = 2 * MINUTE;

/** 30 min or more: 10, 5 and 2 min. 10 min of a Move card: a third of that. */
export const stepsFor = (total: number) => {
    const share = Math.min(1, total / FULL_MS);
    return {
        soon: SOON_MS * share,
        popup: POPUP_MS * share,
        must: MUST_MS * share,
    };
};

export interface HideEnd {
    /** Another one once there is more time. */
    key: string;
    /** Milliseconds; 0 or less once the seekers may start. */
    left: number;
    /** Milliseconds of the whole time to hide. */
    total: number;
}

const lastMoveOf = (clock: GameClock, now: number) =>
    clock.pauses.findLast((p) => p.kind === "move" && p.from <= now);

/** Null without a running round, and while time stands still. */
export const hideEnd = (
    clock: GameClock | null,
    now: number,
): HideEnd | null => {
    if (!clock || clock.foundAt !== null) return null;
    const move = lastMoveOf(clock, now);
    if (move) {
        const others = clock.pauses.filter((p) => p !== move);
        if (isPaused({ ...clock, pauses: others }, now)) return null;
        const left = move.to! - now;
        return {
            key: `move-${move.from}`,
            left: left > 0 ? left - overlap(others, now, move.to!) : left,
            total: move.to! - move.from,
        };
    }
    if (isPaused(clock, now)) return null;
    return {
        key: `hide-${clock.hidingFrom}-${clock.hidingMinutes}`,
        left: timeLeft(seekingFrom(clock), now, clock),
        total: clock.hidingMinutes * MINUTE,
    };
};

/** When the pop-ups start, on the clock; null if that is not known or past. */
export const hideWarningAt = (clock: GameClock | null, now: number) => {
    const end = hideEnd(clock, now);
    if (!clock || !end || end.left <= 0) return null;
    const { popup } = stepsFor(end.total);
    const move = lastMoveOf(clock, now);
    const at = move
        ? move.to! - popup
        : after(clock.hidingFrom, end.total - popup, clock.pauses);
    return at > now && Number.isFinite(at)
        ? { at: Math.round(at), minutes: Math.max(1, Math.round(popup / 6e4)) }
        : null;
};

/** The same for this phone, changing every second. */
export const hideEndNow = computed([gameClock, second], (clock) =>
    hideEnd(clock, gameNow()),
);

/** "soon" in the Hideout, "popup" once to put off, "must" until it is done. */
export type StationStage = "soon" | "popup" | "must";

export interface StationReminder {
    stage: StationStage;
    /** Milliseconds; 0 once the time is up. */
    left: number;
}

/** For a hider in a room who has chosen no station yet; else null. */
export const stationReminder = computed(
    [hider, room, hideEndNow],
    ({ enabled, station, stationPutOff }, session, end) => {
        if (!enabled || !session || station || !end) return null;
        const { soon, popup, must } = stepsFor(end.total);
        const left = Math.max(0, end.left);
        if (left > soon) return null;
        const stage: StationStage =
            left <= must
                ? "must"
                : left <= popup && stationPutOff !== end.key
                  ? "popup"
                  : "soon";
        return { stage, left } satisfies StationReminder;
    },
);

/** "Later": it comes back when it has to be done, and not before. */
export const putOffStation = () => {
    const end = hideEnd(gameClock.get(), gameNow());
    if (end) hider.set({ ...hider.get(), stationPutOff: end.key });
};
