import { useStore } from "@nanostores/react";

import { deckNow, handLimit } from "@/lib/game/hiderDeck";

/** "Your cards, 4 of 6". */
export const useTitle = () => {
    const count = useStore(deckNow)?.hand.length ?? 0;
    const limit = useStore(handLimit);
    return `Your cards, ${count}${Number.isFinite(limit) ? ` of ${limit}` : ""}`;
};
