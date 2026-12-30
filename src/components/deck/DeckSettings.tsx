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
import { packsHere } from "@/lib/game/localCurses";

import { cardMotion, phoneIsCalm } from "./motion";

interface More {
    set: DeckSet;
    label: string;
    hint: string;
}

const EXPANSION: More = {
    set: "expansion",
    label: "Expansion pack",
    hint: "80 more cards, 50 of them curses",
};

export const DeckSettings = () => {
    const sets = useStore(deckSets);
    const other = useStore(dealtBy);
    const deck = useStore(deckNow);
    const local = useStore(packsHere).filter((pack) => pack.cards?.length);
    const more: More[] = [
        EXPANSION,
        ...(local.length
            ? [
                  {
                      set: "area" as const,
                      label: `${local.map((pack) => pack.name).join(" and ")} curses`,
                      hint: "One of each",
                  },
              ]
            : []),
    ];
    const motion = useStore(cardMotion);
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
                more.map(({ set, label, hint }) => (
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
            {sets && other === null && (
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
            )}
        </Section>
    );
};
