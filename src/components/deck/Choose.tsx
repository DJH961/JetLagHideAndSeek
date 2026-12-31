/** The page on which cards are chosen: to keep, to discard, to copy. */
import { useStore } from "@nanostores/react";
import { type ReactNode, useState } from "react";

import {
    actionClass,
    discardClass,
    primaryClass,
} from "@/components/hider/styles";
import { Pair } from "@/components/tabs/parts";
import { canKeep, deckNow, kindOf } from "@/lib/game/hiderDeck";
import { cn } from "@/lib/utils";

import {
    CardTable,
    CardText,
    CardTile,
    HandTray,
    PickHead,
    PURPOSE,
    type Purpose,
} from "./CardTile";
import { GameCard } from "./GameCard";
import { useTitle } from "./handTitle";
import { isCalm } from "./motion";
import { CardPage } from "./Stage";

const LEAVE_MS = 250;

/** The main button; gray, with what is missing, until it can be used. */
export const goClass = (purpose: Purpose) =>
    cn(purpose === "discard" ? discardClass : primaryClass, "jl-go");

export const Choose = ({
    title,
    head,
    sub,
    cards,
    count,
    purpose,
    dealt = false,
    asOne,
    away = "Later",
    onAway,
    onDone,
}: {
    /** Of the page: what it is for. */
    title: string;
    /** What to do. */
    head: string;
    sub?: ReactNode;
    cards: string[];
    count: number;
    purpose: Purpose;
    /** They come from the deck just now. */
    dealt?: boolean;
    /** Time bonuses count as one of them, see `canKeep`. */
    asOne?: true;
    /** The button beside the main one. */
    away?: string;
    onAway: () => void;
    onDone: (chosen: string[]) => void;
}) => {
    const all = count === cards.length;
    const [chosen, setChosen] = useState<string[]>(all ? cards : []);
    const [touched, setTouched] = useState<string | undefined>(
        all ? cards[0] : undefined,
    );
    const [leaving, setLeaving] = useState(false);
    const holds = useTitle();
    const hand = useStore(deckNow)?.hand ?? [];
    const { Icon, word } = PURPOSE[purpose];
    const ready = canKeep({ cards, keep: count, asOne }, chosen);
    // Several time bonuses are one of them for Pocketwatch
    const bonuses = chosen.filter((c) => kindOf(c).type === "bonus").length;
    const counted =
        asOne && bonuses ? chosen.length - bonuses + 1 : chosen.length;
    const missing = count - counted;

    let main: ReactNode;
    if (count === 0) main = "OK";
    else if (ready) {
        main = (
            <>
                <Icon aria-hidden className="size-4 shrink-0" />
                {word} {chosen.length}
            </>
        );
    } else if (missing < 0) main = `${-missing} too many`;
    else main = chosen.length ? `Choose ${missing} more` : `Choose ${count}`;

    const tap = (card: string) => {
        if (leaving) return;
        setTouched(card);
        if (all) return;
        if (chosen.includes(card)) {
            setChosen(chosen.filter((c) => c !== card));
        } else {
            // With one to choose, a tap on another one moves it
            setChosen(count === 1 && !asOne ? [card] : [...chosen, card]);
        }
    };
    return (
        <CardPage
            label={`${title}. ${head}`}
            title={title}
            onClose={leaving ? () => {} : onAway}
            foot={
                <Pair>
                    <button
                        type="button"
                        className={actionClass}
                        disabled={leaving}
                        onClick={onAway}
                    >
                        {away}
                    </button>
                    <button
                        type="button"
                        className={goClass(purpose)}
                        disabled={leaving || !ready}
                        onClick={() => {
                            setLeaving(true);
                            setTimeout(
                                () => onDone(chosen),
                                dealt && !isCalm() ? LEAVE_MS : 0,
                            );
                        }}
                    >
                        {main}
                    </button>
                </Pair>
            }
        >
            <PickHead
                purpose={purpose}
                title={head}
                count={all ? undefined : `${counted} of ${count} chosen`}
                sub={sub}
            />
            {cards.length === 0 ? (
                <p className="text-[15px]">No cards are left in the deck.</p>
            ) : (
                <>
                    <CardTable
                        cards={cards}
                        fit
                        className={
                            dealt
                                ? leaving
                                    ? "jl-leave"
                                    : "jl-pop"
                                : undefined
                        }
                    >
                        {(card, i) => (
                            <CardTile
                                key={card}
                                card={card}
                                nth={i}
                                chosen={chosen.includes(card)}
                                purpose={purpose}
                                onTap={() => tap(card)}
                            />
                        )}
                    </CardTable>
                    <CardText cards={cards} card={touched} />
                </>
            )}
            {dealt && (
                <section
                    aria-label="Your cards"
                    className="jl-strip"
                    data-rows={cards.length > 3 ? 2 : 1}
                >
                    <h3 className="px-2 text-[13px] font-semibold tabular-nums">
                        {holds}
                    </h3>
                    <HandTray count={hand.length}>
                        {hand.map((card) => (
                            <GameCard key={card} kind={kindOf(card)} mini />
                        ))}
                    </HandTray>
                </section>
            )}
        </CardPage>
    );
};
