/** Drawing from the deck in the app, choosing, and keeping to the hand limit. */
import { useStore } from "@nanostores/react";
import { useEffect } from "react";

import { drawText, Fortuna } from "@/components/game/CardReminder";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { Note, Sheet } from "@/components/share/parts";
import { questions } from "@/lib/context";
import {
    deckNow,
    discard,
    drawForQuestion,
    drawId,
    handLimit,
    keepCards,
    kindId,
    kindOf,
} from "@/lib/game/hiderDeck";
import { confirmDrawn } from "@/lib/game/ledger";
import { questionNumber } from "@/lib/numbering";

import { Tray } from "./CardTile";
import { Choose } from "./Choose";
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
    /** Fortuna: they may roll first. */
    die?: boolean;
}

const KEEP_ALL: Record<number, string> = {
    0: "Nothing to keep",
    1: "Keep this card",
    2: "Keep both",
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
        const number =
            offer.key === undefined
                ? 0
                : questionNumber(questions.get(), offer.key);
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
                title={number ? `Question ${number}` : "Your draw"}
                head={
                    offer.keep < offer.cards.length
                        ? `Keep ${offer.keep} of ${offer.cards.length}`
                        : (KEEP_ALL[offer.keep] ?? `Keep all ${offer.keep}`)
                }
                sub={
                    <>
                        {offer.label}
                        {offer.asOne && (
                            <span className="block">
                                Pocketwatch: time bonuses count as one card.
                            </span>
                        )}
                    </>
                }
                cards={offer.cards}
                count={offer.keep}
                asOne={offer.asOne}
                purpose="keep"
                dealt
                onAway={() => putOff.set(id)}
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
                title="Too many cards"
                head={`Discard ${over} of ${hand.length}`}
                sub={`Your hand holds ${limit}. Tap Later to play one instead.`}
                cards={hand}
                count={over}
                purpose="discard"
                onAway={() => putOff.set(hand.join())}
                onDone={discard}
            />
        );
    }

    if (!next || next.key === again) return null;
    const { key, label, cards, die } = next;
    const turn = (deck.draws[drawId(key)] ?? 0) + 1;
    const draw = () => drawForQuestion(key, label, cards);
    // Not between two draws for the same question
    const roll = die && turn === 1;
    return (
        <Sheet key={key} label="Draw your cards" onDismiss={onLater}>
            <p className="text-[13px] text-muted-foreground">{label}</p>
            <h2 className="text-[17px] font-semibold">{drawText(cards)}</h2>
            <Tray>
                <Pile left={deck.pile?.length ?? 100} onTap={draw} />
            </Tray>
            {cards.times > 1 && (
                <Note>
                    Draw {turn} of {cards.times}
                </Note>
            )}
            {roll && <Fortuna askKey={key} />}
            <button
                type="button"
                className={roll ? actionClass : primaryClass}
                onClick={draw}
            >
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
