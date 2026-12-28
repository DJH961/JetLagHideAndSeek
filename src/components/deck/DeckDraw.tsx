/** Drawing from the deck in the app, choosing, and keeping to the hand limit. */
import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import { useState } from "react";

import { PlayingCards } from "@/components/game/CardCount";
import { drawText } from "@/components/game/CardReminder";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { Note, Sheet } from "@/components/share/parts";
import { curseCard, taskText } from "@/lib/game/curses";
import {
    deckNow,
    discard,
    drawForQuestion,
    handLimit,
    keepCards,
    kindOf,
} from "@/lib/game/hiderDeck";
import { sizeNow } from "@/lib/game/ledger";

import { CardPick, useCardName } from "./CardTile";

interface Due {
    key: number;
    label: string;
    cards: { draw: number; keep: number; times: number };
}

/** Put off by hand, for exactly these cards; the hand offers it again. */
export const putOff = atom("");

const costOf = (card: string) =>
    curseCard(kindOf(card).id.replace(/^curse-/, ""))?.cost;

const Texts = ({ cards }: { cards: string[] }) => {
    const nameOf = useCardName();
    const size = useStore(sizeNow);
    return (
        <ul className="flex flex-col gap-1 text-[13px]">
            {cards.map((card) => (
                <li key={card}>
                    <b>{nameOf(card)}:</b> {taskText(kindOf(card).text, size)}
                    {costOf(card) && ` You pay: ${costOf(card)}.`}
                </li>
            ))}
        </ul>
    );
};

const Choose = ({
    title,
    label,
    cards,
    count,
    action,
    onDone,
}: {
    title: string;
    label: string;
    cards: string[];
    count: number;
    action: string;
    onDone: (chosen: string[]) => void;
}) => {
    const all = count === cards.length;
    const [chosen, setChosen] = useState<string[]>(all ? cards : []);
    const later = () => putOff.set(cards.join());
    return (
        <Sheet label={title} onDismiss={later}>
            <p className="text-[13px] text-muted-foreground">{label}</p>
            <h2 className="text-2xl font-bold">{title}</h2>
            <CardPick
                cards={cards}
                chosen={chosen}
                empty="No cards are left in the deck."
                onChange={(next) => {
                    if (all) return;
                    // With one to choose, a tap on another one moves it
                    setChosen(count === 1 ? next.slice(-1) : next);
                }}
            />
            {/* All there is to know, for those which are chosen */}
            <Texts cards={chosen.filter((c) => kindOf(c).type !== "bonus")} />
            <button
                type="button"
                className={primaryClass}
                disabled={chosen.length !== count}
                onClick={() => onDone(chosen)}
            >
                {count === 0 ? "OK" : action}
            </button>
            <button type="button" className={actionClass} onClick={later}>
                Later
            </button>
        </Sheet>
    );
};

export const DeckDraw = ({
    due,
    next,
    onLater,
}: {
    due: Due[];
    next?: Due;
    onLater: () => void;
}) => {
    const deck = useStore(deckNow);
    const limit = useStore(handLimit);
    const later = useStore(putOff);
    if (!deck) return null;
    const { offer, hand } = deck;

    if (offer) {
        if (later === offer.cards.join() && later) return null;
        const times = due.find((d) => d.key === offer.key)?.cards.times;
        return (
            <Choose
                key={offer.cards.join()}
                title={`Keep ${offer.keep} of ${offer.cards.length}`}
                label={offer.label}
                cards={offer.cards}
                count={offer.keep}
                action="Keep"
                onDone={(chosen) => keepCards(chosen, times)}
            />
        );
    }

    const over = hand.length - limit;
    if (over > 0) {
        if (later === hand.join()) return null;
        return (
            <Choose
                key={hand.join()}
                title={`Discard ${over}`}
                label={`Your hand holds ${limit}. Tap Later to play a card instead.`}
                cards={hand}
                count={over}
                action="Discard"
                onDone={(chosen) => discard(chosen)}
            />
        );
    }

    if (!next) return null;
    const { key, label, cards } = next;
    const turn = (deck.draws[key] ?? 0) + 1;
    return (
        <Sheet key={key} label="Draw your cards" onDismiss={onLater}>
            <p className="text-[13px] text-muted-foreground">{label}</p>
            <h2 className="text-2xl font-bold">{drawText(cards)}</h2>
            <div className="flex justify-center">
                <PlayingCards cards={cards} large />
            </div>
            {cards.times > 1 && (
                <Note>
                    Draw {turn} of {cards.times}
                </Note>
            )}
            <button
                type="button"
                className={primaryClass}
                onClick={() => drawForQuestion(key, label, cards)}
            >
                Draw
            </button>
            <button type="button" className={actionClass} onClick={onLater}>
                Later
            </button>
        </Sheet>
    );
};
