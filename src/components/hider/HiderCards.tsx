/**
 * Everything a hider does with cards: what is to be drawn, curses, powerups and
 * time traps. The one place for them, so that a hand of cards in the app can
 * take it over without a change to the screens around it.
 */
import { useStore } from "@nanostores/react";

import { CardsLine } from "@/components/game/CardReminder";
import { HoldControls } from "@/components/game/HoldControls";
import { usesDeck } from "@/lib/game/hiderDeck";
import { gameClock } from "@/lib/game/ledger";
import { room } from "@/lib/share/roomSession";

export const HiderCards = () => {
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const dealt = useStore(usesDeck);
    if (!inRoom && !clock) return null;
    return (
        <section className="flex flex-col gap-2">
            {/* The hand has its own, with how many there are */}
            {!dealt && (
                <h3 className="text-[15px] font-semibold">Your cards</h3>
            )}
            <CardsLine />
            <HoldControls />
        </section>
    );
};
