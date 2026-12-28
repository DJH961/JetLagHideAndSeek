/** Whether this phone deals the hider cards, and which. Off by default. */
import { useStore } from "@nanostores/react";

import { Section, Switch } from "@/components/settingsParts";
import {
    chooseSets,
    deckNow,
    type DeckSet,
    deckSets,
    isUntouched,
} from "@/lib/game/hiderDeck";
import { playedIn } from "@/lib/game/localCurses";

const MORE: { set: DeckSet; label: string; hint: string }[] = [
    {
        set: "expansion",
        label: "Expansion pack",
        hint: "Without Empty Mind, Prophet, 5-Minute King and Sniper",
    },
    { set: "luxembourg", label: "Luxembourg curses", hint: "One of each" },
];

export const DeckSettings = () => {
    const sets = useStore(deckSets);
    const deck = useStore(deckNow);
    const place = useStore(playedIn);
    const running = !!deck && deck.pile !== null && !isUntouched(deck);
    return (
        <Section title="Hider cards">
            <Switch
                label="Cards in the app"
                hint={
                    sets
                        ? "This phone deals them. With several hiders, turn it on for one of you."
                        : "Off: you draw real cards"
                }
                checked={!!sets}
                onChange={(on) => chooseSets(on ? ["base"] : null)}
            />
            {sets &&
                MORE.filter(
                    ({ set }) => set !== "luxembourg" || place !== null,
                ).map(({ set, label, hint }) => (
                    <Switch
                        key={set}
                        label={label}
                        hint={running ? "From the next round on" : hint}
                        checked={sets.includes(set)}
                        onChange={(on) =>
                            chooseSets(
                                on
                                    ? [...sets, set]
                                    : sets.filter((s) => s !== set),
                            )
                        }
                    />
                ))}
        </Section>
    );
};
