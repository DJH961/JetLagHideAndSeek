/** How the hider cards of the app move, on this phone only. */
import { useStore } from "@nanostores/react";

import { Section, Switch } from "@/components/settingsParts";
import { deckSets } from "@/lib/game/hiderDeck";

import { cardMotion, phoneIsCalm } from "./motion";

export const DeckSettings = () => {
    const motion = useStore(cardMotion);
    // Which cards are used is in the set-up, as both sides agree on it
    if (!useStore(deckSets)) return null;
    return (
        <Section title="Hider cards">
            <Switch
                label="Card animations"
                hint={
                    motion && phoneIsCalm()
                        ? "Off, as your phone is set to less motion"
                        : motion
                          ? "Cards are turned over one by one, curses get a star"
                          : "Off: all cards appear at once"
                }
                checked={motion}
                onChange={(on) => cardMotion.set(on)}
            />
        </Section>
    );
};
