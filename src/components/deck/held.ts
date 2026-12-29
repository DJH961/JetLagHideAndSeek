import { atom } from "nanostores";

import type { CardKind } from "@/lib/game/hiderDeck";

/** The card taken out of the hand to look at or play; `as` for a Duplicate. */
export const held = atom<{
    card: string;
    as: CardKind;
    /** Where it lay on the screen. */
    from?: DOMRect;
} | null>(null);
