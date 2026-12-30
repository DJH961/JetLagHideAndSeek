/**
 * Everything a hider does with cards: what is to be drawn, curses, powerups and
 * time traps. The one place for them, so that a hand of cards in the app can
 * take it over without a change to the screens around it.
 */
import { useStore } from "@nanostores/react";

import { CardsLine } from "@/components/game/CardReminder";
import { HoldControls } from "@/components/game/HoldControls";
import { gameClock } from "@/lib/game/ledger";
import { room } from "@/lib/share/roomSession";

export const HiderCards = () => {
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    if (!inRoom && !clock) return null;
    return (
        <section aria-label="Cards" className="flex shrink-0 flex-col gap-2">
            <div className="mx-2 flex flex-col gap-2 empty:hidden">
                <CardsLine />
            </div>
            <HoldControls />
        </section>
    );
};
