/** Curses with which the hider looks into the deck. */
import { useMemo, useState } from "react";

import { actionClass, inputClass } from "@/components/hider/styles";
import { Note } from "@/components/share/parts";
import { Pair } from "@/components/tabs/parts";
import {
    DECK_CURSES,
    type DeckCurse,
    kindId,
    settleCurse,
} from "@/lib/game/hiderDeck";

import {
    CardTable,
    CardText,
    CardTile,
    PickHead,
    useCardName,
} from "./CardTile";
import { goClass } from "./Choose";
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
    const [touched, setTouched] = useState<string>();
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
    const ready = chosen.length === count;
    return (
        <CardPage
            label="Empty Mind"
            title="Empty Mind"
            onClose={onClose}
            foot={
                <Pair>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={onClose}
                    >
                        Later
                    </button>
                    <button
                        type="button"
                        className={goClass("keep")}
                        disabled={!ready}
                        onClick={() => {
                            settleCurse(task, chosen);
                            onClose();
                        }}
                    >
                        {ready
                            ? `Take ${count}`
                            : `Choose ${count - chosen.length}${chosen.length ? " more" : ""}`}
                    </button>
                </Pair>
            }
        >
            <PickHead
                purpose="keep"
                title={`Take any ${count}`}
                count={`${chosen.length} of ${count} chosen`}
            />
            <input
                type="search"
                className={`${inputClass} shrink-0`}
                aria-label="Name of the card"
                placeholder="Name of the card"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
            />
            {shown.length === 0 && <Note>No such card in the deck.</Note>}
            {shown.length > 0 && (
                <CardTable cards={shown} fit>
                    {(card, i) => (
                        <CardTile
                            key={card}
                            card={card}
                            nth={i}
                            chosen={chosen.includes(card)}
                            onTap={() => {
                                setTouched(card);
                                if (chosen.includes(card)) {
                                    setChosen(chosen.filter((c) => c !== card));
                                } else if (chosen.length < count) {
                                    setChosen([...chosen, card]);
                                }
                            }}
                        />
                    )}
                </CardTable>
            )}
            <CardText cards={pile} card={touched} />
        </CardPage>
    );
};

/** Prophet: tapped in the order in which they are to be drawn. */
const Sort = ({ task, pile, onClose }: Props) => {
    const top = pile.slice(0, DECK_CURSES.prophet.cards);
    const [order, setOrder] = useState<string[]>([]);
    const [touched, setTouched] = useState<string>();
    return (
        <CardPage
            label="Prophet"
            title="Prophet"
            onClose={onClose}
            foot={
                <Pair>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={onClose}
                    >
                        Later
                    </button>
                    <button
                        type="button"
                        className={goClass("keep")}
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
            <PickHead
                purpose="keep"
                title="Tap them in your order"
                sub="Number 1 is drawn first. The rest keeps its order behind them."
            />
            <CardTable cards={top} fit>
                {(card, i) => (
                    <CardTile
                        key={card}
                        card={card}
                        nth={i}
                        place={order.indexOf(card) + 1}
                        onTap={() => {
                            setTouched(card);
                            setOrder(
                                order.includes(card)
                                    ? order.filter((c) => c !== card)
                                    : [...order, card],
                            );
                        }}
                    />
                )}
            </CardTable>
            <CardText cards={top} card={touched} />
        </CardPage>
    );
};

export const DeckTask = (props: Props) =>
    props.task.card === "prophet" ? <Sort {...props} /> : <Search {...props} />;
