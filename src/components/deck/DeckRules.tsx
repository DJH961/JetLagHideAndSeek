/** In the house rules: real cards or cards in the app, and which. */
import { useStore } from "@nanostores/react";

import { ChoiceRow } from "@/components/tabs/ChoiceRow";
import { Rows } from "@/components/tabs/parts";
import { appCardsText } from "@/lib/game/flow";
import { deckCards, kindOf } from "@/lib/game/hiderDeck";
import { houseRules } from "@/lib/game/ledger";
import { localCards } from "@/lib/game/localCurses";
import type { AppCards } from "@/lib/game/model";
import { requestRules } from "@/lib/game/requests";

/** Which curses there are is chosen on their own page. */
const words = (cards?: AppCards) =>
    appCardsText(cards && [[], !!cards.balanced]);

/** "67 time bonuses, 29 powerups, 74 curses". */
const useMix = () => {
    const cards = useStore(deckCards).map((c) => kindOf(c).type);
    const count = (type: string) => cards.filter((t) => t === type).length;
    return `${cards.length} cards: ${count("bonus")} time bonuses, ${count("power")} powerups, ${count("curse")} curses`;
};

export const DeckRules = () => {
    const cards = useStore(houseRules).appCards;
    const mix = useMix();
    // Curses made for the place are part of its preset
    const regional = useStore(localCards).length > 0;
    const ask = (next: AppCards | undefined) =>
        requestRules({ appCards: next }, `Hider cards: ${words(next)}`);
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
                    ask(
                        value === "app"
                            ? (cards ?? (regional ? { sets: ["area"] } : {}))
                            : undefined,
                    )
                }
            />
            {cards && (
                <>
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
