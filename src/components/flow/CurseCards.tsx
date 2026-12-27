import { useStore } from "@nanostores/react";
import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { CurseDeckSetup } from "@/components/curses/CurseDeck";
import { curseDeck } from "@/lib/game/ledger";
import { cn } from "@/lib/utils";

/** One row of the set-up and the house rules; opens the list of cards. */
export const CurseCards = () => {
    const count = useStore(curseDeck)?.cards.length ?? 0;
    const [open, setOpen] = useState(false);
    return (
        <div>
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="flex min-h-11 w-full items-center justify-between gap-3 py-1.5 text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                Curse cards: {count ? `${count} numbered` : "standard"}
                <ChevronDown
                    aria-hidden
                    className={cn("size-5 shrink-0", open && "rotate-180")}
                />
            </button>
            {open && (
                <div className="pb-3">
                    <CurseDeckSetup />
                </div>
            )}
        </div>
    );
};
