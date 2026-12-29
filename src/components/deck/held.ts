import { atom } from "nanostores";

import type { CardKind } from "@/lib/game/hiderDeck";

/** The card taken out of the hand to look at or play; `as` for a Duplicate. */
export const held = atom<{
    card: string;
    as: CardKind;
    /** Where it lay on the screen. */
    from?: DOMRect;
} | null>(null);

/** Put off by hand, for exactly these cards; the hand offers it again. */
export const putOff = atom("");

/** The drawn cards which were turned over already, joined. */
export const opened = atom("");
