/** How many cards the hiders may hold; kept on this phone, for each round. */
import { persistentAtom } from "@nanostores/persistent";
import { computed } from "nanostores";

import { curses, gameClock } from "./ledger";

export const HAND_LIMIT = 6;

const hand = persistentAtom<{ round: number; extra: number }>(
    "handExtra",
    { round: 0, extra: 0 },
    { encode: JSON.stringify, decode: JSON.parse },
);

/** Cards more than usual, by cards which expand the hand. */
export const extraCards = computed([hand, gameClock], (stored, clock) =>
    stored.round === (clock?.hidingFrom ?? 0) ? stored.extra : 0,
);

/** Each Pocketwatch takes one off for the rest of the round. */
export const pocketwatches = computed(
    curses,
    (all) =>
        all.filter((c) => c.card === "pocketwatch" && c.liftedAt === undefined)
            .length,
);

/** What the hiders may hold of real cards; `hiderDeck.ts` for the others. */
export const realHandLimit = computed(
    [extraCards, pocketwatches],
    (extra, less) => Math.max(0, HAND_LIMIT + extra - less),
);

export const setExtraCards = (extra: number) =>
    hand.set({
        round: gameClock.get()?.hidingFrom ?? 0,
        extra: Math.max(0, extra),
    });
