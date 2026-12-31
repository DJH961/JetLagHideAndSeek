/** The page on which cards are chosen: to keep, or to discard. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import {
    actionClass,
    discardClass,
    primaryClass,
} from "@/components/hider/styles";
import { Pair } from "@/components/tabs/parts";
import { canKeep, deckNow, kindOf } from "@/lib/game/hiderDeck";

import { CardPick } from "./CardPick";
import { HandTray, PURPOSE } from "./CardTile";
import { GameCard } from "./GameCard";
import { useTitle } from "./handTitle";
import { isCalm } from "./motion";
import { CardPage } from "./Stage";

const LEAVE_MS = 300;

export const Choose = ({
    title,
    label,
    cards,
    count,
    dealt = false,
    asOne,
    purpose,
    away = "Later",
    onAway,
    onDone,
}: {
    title: string;
    label?: string;
    cards: string[];
    count: number;
    /** They come from the deck just now. */
    dealt?: boolean;
    /** Time bonuses count as one of them, see `canKeep`. */
    asOne?: true;
    purpose: "keep" | "discard";
    /** The button beside the main one. */
    away?: string;
    onAway: () => void;
    onDone: (chosen: string[]) => void;
}) => {
    const all = count === cards.length;
    const [chosen, setChosen] = useState<string[]>(all ? cards : []);
    const [leaving, setLeaving] = useState(false);
    const holds = useTitle();
    const hand = useStore(deckNow)?.hand ?? [];
    const { Icon, word } = PURPOSE[purpose];
    const ready = canKeep({ cards, keep: count, asOne }, chosen);
    // Several time bonuses are one of them for Pocketwatch
    const bonuses = chosen.filter((c) => kindOf(c).type === "bonus").length;
    const counted = chosen.length - (asOne ? Math.max(0, bonuses - 1) : 0);
    const number = ready ? chosen.length : count;
    return (
        <CardPage
            label={title}
            title={title}
            fits
            onClose={leaving ? () => {} : onAway}
            foot={
                <>
                    {dealt && (
                        <div className="jl-strip flex flex-col gap-1">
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
                            onClick={onAway}
                        >
                            {away}
                        </button>
                        <button
                            type="button"
                            className={
                                purpose === "discard"
                                    ? discardClass
                                    : primaryClass
                            }
                            disabled={leaving || !ready}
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
                                    <Icon
                                        aria-hidden
                                        className="size-4 shrink-0"
                                    />
                                    {word}
                                    {number > 1 && ` ${number}`}
                                </>
                            )}
                        </button>
                    </Pair>
                </>
            }
        >
            <div className="jl-page mx-auto flex w-full max-w-md flex-col gap-2 p-2">
                {label && (
                    <p className="px-2 text-[13px] text-muted-foreground">
                        {label}
                        {asOne &&
                            !all &&
                            ". Pocketwatch: all time bonuses together count as one card."}
                    </p>
                )}
                <CardPick
                    cards={cards}
                    chosen={chosen}
                    count={`${counted} of ${count} chosen`}
                    title={title}
                    of={dealt ? "draw" : "hand"}
                    purpose={purpose}
                    fixed={all}
                    className={
                        dealt ? (leaving ? "jl-leave" : "jl-pop") : undefined
                    }
                    empty="No cards are left in the deck."
                    onChange={(next) => {
                        if (leaving) return;
                        // With one to choose, a tap on another one moves it
                        setChosen(
                            count === 1 && !asOne ? next.slice(-1) : next,
                        );
                    }}
                />
            </div>
        </CardPage>
    );
};
