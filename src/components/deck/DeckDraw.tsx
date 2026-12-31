/** Drawing from the deck in the app, choosing, and keeping to the hand limit. */
import { useStore } from "@nanostores/react";
import { Check, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { drawText, Fortuna } from "@/components/game/CardReminder";
import {
    actionClass,
    discardClass,
    primaryClass,
} from "@/components/hider/styles";
import { Note, Sheet } from "@/components/share/parts";
import { Pair } from "@/components/tabs/parts";
import { questions } from "@/lib/context";
import { curseCard, taskText } from "@/lib/game/curses";
import {
    canKeep,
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
import { questionNumber } from "@/lib/numbering";
import { cn } from "@/lib/utils";

import {
    CardPick,
    HandTray,
    type Purpose,
    Tray,
    useCardName,
} from "./CardTile";
import { CardBack, GameCard } from "./GameCard";
import { HeldNow, useTitle } from "./Hand";
import { held, opened, putOff } from "./held";
import { isCalm } from "./motion";
import { Opening } from "./Opening";
import { SendOff } from "./SendOff";
import { CardPage, CurseCast } from "./Stage";

interface Due {
    key: number;
    label: string;
    cards: { draw: number; keep: number; times: number };
    /** Fortuna: they may roll first. */
    die?: boolean;
}

const costOf = (card: string) =>
    curseCard(kindOf(card).id.replace(/^curse-/, ""))?.cost;

/** All there is to know, for those which are chosen. */
const Texts = ({ cards }: { cards: string[] }) => {
    const nameOf = useCardName();
    const size = useStore(sizeNow);
    return (
        <ul className="flex flex-col divide-y rounded-md border bg-card empty:hidden">
            {cards.map((card) => (
                <li key={card} className="px-3 py-2 text-[13px]">
                    <b className="block text-[15px] font-semibold">
                        {nameOf(card)}
                    </b>
                    <span className="text-muted-foreground">
                        {textOf(card)}
                        {costOf(card) &&
                            ` You pay: ${taskText(costOf(card)!, size)}.`}
                    </span>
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
    asOne,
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
    /** Time bonuses count as one of them, see `canKeep`. */
    asOne?: true;
    purpose: Purpose;
    onDone: (chosen: string[]) => void;
}) => {
    const all = count === cards.length;
    const [chosen, setChosen] = useState<string[]>(all ? cards : []);
    const [leaving, setLeaving] = useState(false);
    const later = () => putOff.set(cards.join());
    const nameOf = useCardName();
    const holds = useTitle();
    const hand = useStore(deckNow)?.hand ?? [];
    return (
        <CardPage
            label={title}
            title={title}
            onClose={leaving ? () => {} : later}
            foot={
                <>
                    {dealt && (
                        <div className="flex flex-col gap-1">
                            <h3 className="px-4 text-[13px] font-semibold tabular-nums">
                                {holds}
                            </h3>
                            <HandTray count={hand.length} next={count}>
                                {hand.map((card) => (
                                    <span key={card} className="min-w-0">
                                        <GameCard kind={kindOf(card)} mini />
                                    </span>
                                ))}
                            </HandTray>
                        </div>
                    )}
                    <Pair className="mx-2">
                        <button
                            type="button"
                            className={actionClass}
                            disabled={leaving}
                            onClick={later}
                        >
                            Later
                        </button>
                        <button
                            type="button"
                            className={
                                purpose === "discard"
                                    ? discardClass
                                    : primaryClass
                            }
                            disabled={
                                leaving ||
                                !canKeep({ cards, keep: count, asOne }, chosen)
                            }
                            onClick={() => {
                                setLeaving(true);
                                setTimeout(
                                    () => onDone(chosen),
                                    dealt && !isCalm() ? LEAVE_MS : 0,
                                );
                            }}
                        >
                            {count === 0 ? (
                                "OK"
                            ) : (
                                <>
                                    {purpose === "discard" ? (
                                        <Trash2
                                            aria-hidden
                                            className="size-4 shrink-0"
                                        />
                                    ) : (
                                        <Check
                                            aria-hidden
                                            className="size-4 shrink-0"
                                        />
                                    )}
                                    <span className="min-w-0 break-words">
                                        {action}
                                        {chosen.length === 1 &&
                                            ` ${nameOf(chosen[0])}`}
                                    </span>
                                </>
                            )}
                        </button>
                    </Pair>
                </>
            }
        >
            <div className="mx-auto flex w-full max-w-md flex-col gap-2 p-2">
                <p className="px-2 text-[13px] text-muted-foreground">
                    {label}
                    {asOne &&
                        !all &&
                        ". Pocketwatch: all time bonuses together count as one card."}
                </p>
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
                        setChosen(
                            count === 1 && !asOne ? next.slice(-1) : next,
                        );
                    }}
                />
                <Texts cards={chosen} />
            </div>
        </CardPage>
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
                title={`${number ? `Question ${number}: draw` : "Draw"} ${offer.cards.length}, keep ${offer.keep}`}
                label={offer.label}
                cards={offer.cards}
                count={offer.keep}
                asOne={offer.asOne}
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
    const { key, label, cards, die } = next;
    const turn = (deck.draws[drawId(key)] ?? 0) + 1;
    const draw = () => drawForQuestion(key, label, cards);
    // Not between two draws for the same question
    const roll = die && turn === 1;
    return (
        <Sheet key={key} label="Draw your cards" onDismiss={onLater}>
            <p className="text-[13px] text-muted-foreground">{label}</p>
            <h2 className="text-[17px] font-semibold">{drawText(cards)}</h2>
            <Tray of="draw">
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
