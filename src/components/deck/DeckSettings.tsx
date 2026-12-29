/** Whether this phone deals the hider cards, and which. Off by default. */
import { useStore } from "@nanostores/react";

import { Section, Switch } from "@/components/settingsParts";
import {
    chooseSets,
    dealtBy,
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
        hint: "80 more cards, 50 of them curses",
    },
    { set: "luxembourg", label: "Luxembourg curses", hint: "One of each" },
];

export const DeckSettings = () => {
    const sets = useStore(deckSets);
    const other = useStore(dealtBy);
    const deck = useStore(deckNow);
    const place = useStore(playedIn);
    const running = !!deck && deck.pile !== null && !isUntouched(deck);
    return (
        <Section title="Hider cards">
            <Switch
                label="Cards in the app"
                hint={
                    other !== null
                        ? `${other || "Another hider"} deals. Turn on to deal here instead, from a new deck.`
                        : sets
                          ? "This phone deals them, for all hiders"
                          : "Off: you draw real cards"
                }
                checked={!!sets && other === null}
                onChange={(on) => chooseSets(on ? (sets ?? ["base"]) : null)}
            />
            {sets &&
                other === null &&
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
