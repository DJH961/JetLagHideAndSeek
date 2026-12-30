/** Drawing from the deck in the app, choosing, and keeping to the hand limit. */
import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import { drawText } from "@/components/game/CardReminder";
import {
    actionClass,
    discardClass,
    primaryClass,
} from "@/components/hider/styles";
import { Note, Sheet } from "@/components/share/parts";
import { curseCard, taskText } from "@/lib/game/curses";
import {
    deckNow,
    discard,
    drawForQuestion,
    drawId,
    handLimit,
    keepCards,
    kindId,
    kindOf,
    textOf,
} from "@/lib/game/hiderDeck";
import { confirmDrawn, sizeNow } from "@/lib/game/ledger";
import { cn } from "@/lib/utils";

import { CardPick, type Purpose, Tray, useCardName } from "./CardTile";
import { CardBack } from "./GameCard";
import { HeldNow } from "./Hand";
import { held, opened, putOff } from "./held";
import { isCalm } from "./motion";
import { Opening } from "./Opening";
import { SendOff } from "./SendOff";
import { CurseCast } from "./Stage";

interface Due {
    key: number;
    label: string;
    cards: { draw: number; keep: number; times: number };
}

const costOf = (card: string) =>
    curseCard(kindOf(card).id.replace(/^curse-/, ""))?.cost;

/** All there is to know, for those which are chosen. */
const Texts = ({ cards }: { cards: string[] }) => {
    const nameOf = useCardName();
    const size = useStore(sizeNow);
    return (
        <ul className="flex flex-col gap-1 text-[13px] empty:hidden">
            {cards.map((card) => (
                <li key={card}>
                    <b>{nameOf(card)}:</b> {textOf(card)}
                    {costOf(card) &&
                        ` You pay: ${taskText(costOf(card)!, size)}.`}
                </li>
            ))}
        </ul>
    );
};

const LEAVE_MS = 300;

const Choose = ({
    title,
    label,
    cards,
    count,
    action,
    dealt = false,
    purpose,
    onDone,
}: {
    title: string;
    label: string;
    cards: string[];
    count: number;
    action: string;
    /** They come from the deck just now. */
    dealt?: boolean;
    purpose: Purpose;
    onDone: (chosen: string[]) => void;
}) => {
    const all = count === cards.length;
    const [chosen, setChosen] = useState<string[]>(all ? cards : []);
    const [leaving, setLeaving] = useState(false);
    const later = () => putOff.set(cards.join());
    return (
        <Sheet label={title} onDismiss={leaving ? () => {} : later}>
            <p className="text-[13px] text-muted-foreground">{label}</p>
            <h2 className="text-2xl font-bold">{title}</h2>
            <CardPick
                cards={cards}
                chosen={chosen}
                of={dealt ? "draw" : "hand"}
                purpose={purpose}
                className={
                    dealt
                        ? cn("jl-row", leaving ? "jl-leave" : "jl-pop")
                        : undefined
                }
                empty="No cards are left in the deck."
                onChange={(next) => {
                    if (all || leaving) return;
                    // With one to choose, a tap on another one moves it
                    setChosen(count === 1 ? next.slice(-1) : next);
                }}
            />
            <Texts cards={chosen.filter((c) => kindOf(c).type !== "bonus")} />
            <button
                type="button"
                className={purpose === "discard" ? discardClass : primaryClass}
                disabled={leaving || chosen.length !== count}
                onClick={() => {
                    setLeaving(true);
                    setTimeout(
                        () => onDone(chosen),
                        dealt && !isCalm() ? LEAVE_MS : 0,
                    );
                }}
            >
                {count === 0 ? "OK" : action}
            </button>
            <button
                type="button"
                className={actionClass}
                disabled={leaving}
                onClick={later}
            >
                Later
            </button>
        </Sheet>
    );
};

/** The deck itself, a little thinner as it runs out. */
const Pile = ({ left, onTap }: { left: number; onTap: () => void }) => (
    <button
        type="button"
        aria-label="Draw from the deck"
        onClick={onTap}
        className="relative mx-auto block !w-28 !flex-none !basis-auto rounded focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring"
    >
        {[3, 2, 1, 0]
            .filter((i) => left > i * 20)
            .map((i) => (
                <CardBack
                    key={i}
                    className={i ? "!absolute inset-0" : undefined}
                    style={{ translate: `${i * 3}px ${i * 3}px` }}
                />
            ))}
    </button>
);

const Draw = ({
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
    const turned = useStore(opened);
    // Answered again after an undo, when its cards were drawn already
    const again = due.find(
        (d) => (deck?.draws[drawId(d.key)] ?? 0) >= d.cards.times,
    )?.key;
    useEffect(() => {
        if (again !== undefined) confirmDrawn(again);
    }, [again]);
    if (!deck) return null;
    const { offer, hand } = deck;

    if (offer) {
        if (later === offer.cards.join() && later) return null;
        const times = due.find((d) => d.key === offer.key)?.cards.times;
        const keep = (chosen: string[]) => {
            keepCards(chosen, times);
            // It may not stay in the hand
            const now = chosen.find((c) => kindId(c) === "curse-empty-mind");
            if (now) held.set({ card: now, as: kindOf(now) });
        };
        const id = offer.cards.join();
        if (id && turned !== id && !isCalm()) {
            const all = offer.keep === offer.cards.length;
            const some = `Choose ${offer.keep}`;
            return (
                <Opening
                    key={id}
                    label={offer.label}
                    cards={offer.cards}
                    done={!all ? some : offer.keep === 1 ? "Keep" : "Keep all"}
                    onDone={() => (all ? keep(offer.cards) : opened.set(id))}
                    onSkip={() => opened.set(id)}
                />
            );
        }
        return (
            <Choose
                key={id}
                title={
                    offer.keep === offer.cards.length
                        ? `You keep ${offer.keep === 1 ? "this one" : "them all"}`
                        : `Keep ${offer.keep} of ${offer.cards.length}`
                }
                label={offer.label}
                cards={offer.cards}
                count={offer.keep}
                action="Keep"
                purpose="keep"
                dealt
                onDone={keep}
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
                purpose="discard"
                onDone={discard}
            />
        );
    }

    if (!next || next.key === again) return null;
    const { key, label, cards } = next;
    const turn = (deck.draws[drawId(key)] ?? 0) + 1;
    const draw = () => drawForQuestion(key, label, cards);
    return (
        <Sheet key={key} label="Draw your cards" onDismiss={onLater}>
            <p className="text-[13px] text-muted-foreground">{label}</p>
            <h2 className="text-2xl font-bold">{drawText(cards)}</h2>
            <Tray of="draw">
                <Pile left={deck.pile?.length ?? 100} onTap={draw} />
            </Tray>
            {cards.times > 1 && (
                <Note>
                    Draw {turn} of {cards.times}
                </Note>
            )}
            <button type="button" className={primaryClass} onClick={draw}>
                Draw
            </button>
            <button type="button" className={actionClass} onClick={onLater}>
                Later
            </button>
        </Sheet>
    );
};

export const DeckDraw = (props: Parameters<typeof Draw>[0]) => (
    <>
        <Draw {...props} />
        <HeldNow />
        <CurseCast />
        <SendOff />
    </>
);
