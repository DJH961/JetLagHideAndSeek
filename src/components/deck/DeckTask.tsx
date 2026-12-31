/** Curses with which the hider looks into the deck. */
import { useMemo, useState } from "react";

import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { Note, Sheet } from "@/components/share/parts";
import {
    DECK_CURSES,
    type DeckCurse,
    kindId,
    settleCurse,
} from "@/lib/game/hiderDeck";

import { cardGrid, CardPick, CardTile, Tray, useCardName } from "./CardTile";

type Task = { by: string; card: DeckCurse };
interface Props {
    task: Task;
    pile: string[];
    onClose: () => void;
}

/** Empty Mind: any cards of the deck. */
const Search = ({ task, pile, onClose }: Props) => {
    const nameOf = useCardName();
    const [query, setQuery] = useState("");
    const [chosen, setChosen] = useState<string[]>([]);
    const count = Math.min(DECK_CURSES["empty-mind"].cards, pile.length);
    // Equal cards once, or as often as they were chosen and one more
    const shown = useMemo(() => {
        const seen = new Set<string>();
        return [...pile]
            .sort((a, b) => a.localeCompare(b))
            .filter((card) => {
                if (chosen.includes(card)) return true;
                if (seen.has(kindId(card))) return false;
                seen.add(kindId(card));
                return nameOf(card)
                    .toLowerCase()
                    .includes(query.trim().toLowerCase());
            });
    }, [pile, chosen, query]);
    return (
        <Sheet label="Empty Mind" onDismiss={onClose}>
            <h2 className="text-2xl font-bold">
                Choose any {count}, {chosen.length} so far
            </h2>
            <input
                type="search"
                className={inputClass}
                aria-label="Name of the card"
                placeholder="Name of the card"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
            />
            <div className="h-[45dvh] overflow-y-auto overflow-x-hidden">
                <CardPick
                    of="draw"
                    cards={shown}
                    chosen={chosen}
                    purpose="keep"
                    empty="No such card in the deck."
                    onChange={(next) => next.length <= count && setChosen(next)}
                />
            </div>
            <button type="button" className={actionClass} onClick={onClose}>
                Later
            </button>
            <button
                type="button"
                className={primaryClass}
                disabled={chosen.length !== count}
                onClick={() => {
                    settleCurse(task, chosen);
                    onClose();
                }}
            >
                Take them
            </button>
        </Sheet>
    );
};

/** Prophet: tapped in the order in which they are to be drawn. */
const Sort = ({ task, pile, onClose }: Props) => {
    const top = pile.slice(0, DECK_CURSES.prophet.cards);
    const [order, setOrder] = useState<string[]>([]);
    return (
        <Sheet label="Prophet" onDismiss={onClose}>
            <h2 className="text-2xl font-bold">Tap them in your order</h2>
            <Note>
                Number 1 is drawn first. The rest keeps its order behind them.
            </Note>
            <Tray
                of="draw"
                className={`${cardGrid} max-h-[50dvh] overflow-y-auto overflow-x-hidden`}
            >
                {top.map((card) => (
                    <CardTile
                        key={card}
                        card={card}
                        place={order.indexOf(card) + 1 || undefined}
                        onTap={() =>
                            setOrder(
                                order.includes(card)
                                    ? order.filter((c) => c !== card)
                                    : [...order, card],
                            )
                        }
                    />
                ))}
            </Tray>
            <button type="button" className={actionClass} onClick={onClose}>
                Later
            </button>
            <button
                type="button"
                className={primaryClass}
                disabled={order.length === 0}
                onClick={() => {
                    settleCurse(task, [
                        ...order,
                        ...top.filter((c) => !order.includes(c)),
                    ]);
                    onClose();
                }}
            >
                Put them back
            </button>
        </Sheet>
    );
};

export const DeckTask = (props: Props) =>
    props.task.card === "prophet" ? <Sort {...props} /> : <Search {...props} />;
