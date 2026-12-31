/** Curses with which the hider looks into the deck. */
import { useMemo, useState } from "react";

import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { Pair } from "@/components/tabs/parts";
import {
    DECK_CURSES,
    type DeckCurse,
    kindId,
    settleCurse,
} from "@/lib/game/hiderDeck";
import { cn } from "@/lib/utils";

import { CardPick } from "./CardPick";
import { useCardName } from "./CardTile";
import { CardPage } from "./Stage";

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
        <CardPage
            label="Empty Mind"
            title={`Choose any ${count}`}
            onClose={onClose}
            foot={
                <Pair className="mx-2">
                    <button
                        type="button"
                        className={actionClass}
                        onClick={onClose}
                    >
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
                        Take {count}
                    </button>
                </Pair>
            }
        >
            <div className="jl-page mx-auto flex h-full w-full max-w-md flex-col gap-2 p-2">
                <input
                    type="search"
                    className={cn(inputClass, "shrink-0")}
                    aria-label="Name of the card"
                    placeholder="Name of the card"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                />
                <CardPick
                    of="draw"
                    cards={shown}
                    chosen={chosen}
                    count={`${chosen.length} of ${count} chosen`}
                    title={`Choose any ${count}`}
                    purpose="keep"
                    scrolls
                    empty="No such card in the deck."
                    onChange={(next) => next.length <= count && setChosen(next)}
                />
            </div>
        </CardPage>
    );
};

/** Prophet: tapped in the order in which they are to be drawn. */
const Sort = ({ task, pile, onClose }: Props) => {
    const top = pile.slice(0, DECK_CURSES.prophet.cards);
    const [order, setOrder] = useState<string[]>([]);
    return (
        <CardPage
            label="Prophet"
            title="The next cards"
            fits
            onClose={onClose}
            foot={
                <Pair className="mx-2">
                    <button
                        type="button"
                        className={actionClass}
                        onClick={onClose}
                    >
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
                </Pair>
            }
        >
            <div className="jl-page mx-auto flex w-full max-w-md flex-col gap-2 p-2">
                <p className="px-2 text-[13px] text-muted-foreground">
                    Number 1 is drawn first, the rest after them.
                </p>
                <CardPick
                    of="draw"
                    cards={top}
                    chosen={order}
                    purpose="order"
                    onChange={setOrder}
                />
            </div>
        </CardPage>
    );
};

export const DeckTask = (props: Props) =>
    props.task.card === "prophet" ? <Sort {...props} /> : <Search {...props} />;
