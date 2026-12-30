/** In the house rules: real cards or cards in the app, and which. */
import { useStore } from "@nanostores/react";

import { ChoiceRow } from "@/components/tabs/ChoiceRow";
import { Rows, SwitchRow } from "@/components/tabs/parts";
import { appCardsText } from "@/lib/game/flow";
import { deckCards, kindOf } from "@/lib/game/hiderDeck";
import { houseRules } from "@/lib/game/ledger";
import { packsHere } from "@/lib/game/localCurses";
import type { AppCards } from "@/lib/game/model";
import { requestRules } from "@/lib/game/requests";

const words = (cards?: AppCards) =>
    appCardsText(cards && [cards.sets ?? [], !!cards.balanced]);

/** For the line under the heading. */
export const useDeckRulesText = () => {
    const text = words(useStore(houseRules).appCards);
    return text[0].toUpperCase() + text.slice(1);
};

/** "67 time bonuses, 29 powerups, 74 curses". */
const useMix = () => {
    const cards = useStore(deckCards).map((c) => kindOf(c).type);
    const count = (type: string) => cards.filter((t) => t === type).length;
    return `${cards.length} cards: ${count("bonus")} time bonuses, ${count("power")} powerups, ${count("curse")} curses`;
};

export const DeckRules = () => {
    const cards = useStore(houseRules).appCards;
    const local = useStore(packsHere).filter((pack) => pack.cards?.length);
    const mix = useMix();
    const ask = (next: AppCards | undefined) =>
        requestRules({ appCards: next }, `Hider cards: ${words(next)}`);
    const sets = cards?.sets ?? [];
    const withSet = (set: (typeof sets)[number], on: boolean) =>
        ask({
            ...cards,
            sets: on ? [...sets, set] : sets.filter((s) => s !== set),
        });
    return (
        <Rows>
            <ChoiceRow
                title="Hider cards"
                hint="Seekers see here which are used"
                value={cards ? "app" : "real"}
                options={[
                    { value: "real", label: "Real cards" },
                    { value: "app", label: "In the app" },
                ]}
                onChange={(value) =>
                    ask(value === "app" ? (cards ?? {}) : undefined)
                }
            />
            {cards && (
                <>
                    <SwitchRow
                        title="Expansion pack"
                        hint="80 more cards, 50 of them curses"
                        checked={sets.includes("expansion")}
                        onChange={(on) => withSet("expansion", on)}
                    />
                    {(local.length > 0 || sets.includes("area")) && (
                        <SwitchRow
                            title={
                                local.length
                                    ? `${local.map((pack) => pack.name).join(" and ")} curses`
                                    : "Local curses"
                            }
                            hint="One of each"
                            checked={sets.includes("area")}
                            onChange={(on) => withSet("area", on)}
                        />
                    )}
                    <ChoiceRow
                        title="Mix"
                        value={cards.balanced ? "balanced" : "printed"}
                        options={[
                            { value: "printed", label: "As printed" },
                            { value: "balanced", label: "Balanced" },
                        ]}
                        onChange={(value) =>
                            ask({
                                ...cards,
                                balanced: value === "balanced" || undefined,
                            })
                        }
                    />
                    <p className="px-4 py-2 text-[13px] text-muted-foreground">
                        {cards.balanced
                            ? "All curses stay in. There are more time bonuses and powerups, about 2 and 1 for each curse."
                            : "Every card as often as in the box."}{" "}
                        {mix}. Changes count from the next round once cards were
                        drawn.
                    </p>
                </>
            )}
        </Rows>
    );
};
