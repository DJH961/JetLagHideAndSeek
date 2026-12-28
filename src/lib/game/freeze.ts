/**
 * Seekers who may not go on: after a wrong Long Shot, or while the hiders move.
 * Where they must stay is known to this phone only.
 */
import { persistentAtom } from "@nanostores/persistent";

import { here, metres, type Spot } from "./cursePlace";
import { activeCurses } from "./curses";
import { gameClock, gameNow } from "./ledger";
import { shotState } from "./longShot";
import { endOf } from "./model";
import { movingNow } from "./move";

/** So far they may stray, besides what the GPS is off by. */
export const FREEZE_M = 100;

const spots = persistentAtom<Record<string, Spot>>(
    "freezeSpots",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

export interface Freeze {
    id: string;
    until: number;
    why: string;
}

/** What freezes the seekers now; the one which lasts longest. */
export const freezeNow = (now = gameNow()): Freeze | null => {
    const move = movingNow(now);
    if (move) {
        return {
            id: `move-${move.from}`,
            until: move.to!,
            why: "The hiders move",
        };
    }
    const pauses = gameClock.get()?.pauses;
    const [last] = activeCurses(now)
        .filter((c) => c.shot && shotState(c, now) === "frozen")
        .map((c) => ({ id: c.id, until: endOf(c, pauses), why: c.name }))
        .sort((a, b) => b.until - a.until);
    return last ?? null;
};

export const freezeSpot = (id: string): Spot | undefined => spots.get()[id];

/** Stay here from now on, such as after getting off. */
export const freezeHere = (id: string, at: Spot | null = here()) => {
    if (at) spots.set({ ...spots.get(), [id]: { lat: at.lat, lng: at.lng } });
};

/** How far they are from where they must stay; null when not known. */
export const strayed = (id: string, at = here()) => {
    const spot = freezeSpot(id);
    return spot && at ? metres(spot, at) : null;
};
