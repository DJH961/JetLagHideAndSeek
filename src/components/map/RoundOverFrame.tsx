/** A calm frame and a label: the map shows a finished round. */
import { useStore } from "@nanostores/react";

import { gameClock } from "@/lib/game/ledger";

export const RoundOver = () => {
    const over = useStore(gameClock)?.foundAt != null;
    if (!over) return null;
    return (
        <div
            className="pointer-events-none absolute inset-0 z-[1000] border-[6px] border-primary/70"
            role="status"
        >
            <span className="absolute left-2 top-[calc(env(safe-area-inset-top)+104px)] rounded-full bg-primary px-3 py-1 text-[13px] font-semibold text-primary-foreground shadow-md">
                Round over
            </span>
        </div>
    );
};
