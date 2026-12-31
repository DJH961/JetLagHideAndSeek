/** Choosing cards: they lie on a tray, and the last one is told below it. */
import { type CSSProperties, useState } from "react";

import {
    actionClass,
    discardClass,
    primaryClass,
} from "@/components/hider/styles";
import { Maximize2 } from "@/components/icons";
import { Note } from "@/components/share/parts";
import { Pair } from "@/components/tabs/parts";
import { kindOf } from "@/lib/game/hiderDeck";
import { cn } from "@/lib/utils";

import { CardTile, columns, PURPOSE, type Purpose, Tray } from "./CardTile";
import { tornWide } from "./CurseStar";
import { GameCard } from "./GameCard";
import { HeldCards } from "./Stage";

/** The longest ones, which decide how much room is kept. */
const longest = (cards: string[]) =>
    [...cards]
        .sort((a, b) => kindOf(b).text.length - kindOf(a).text.length)
        .slice(0, 3);

/**
 * The full card in small. All of them lie at the same place, seen or not, so
 * that it is high enough for each and nothing moves with a tap.
 */
const Told = ({
    cards,
    shown,
    onOpen,
}: {
    cards: string[];
    shown: string;
    onOpen: () => void;
}) => (
    <div className="jl-told">
        {(cards.length > 12
            ? [...new Set([shown, ...longest(cards)])]
            : cards
        ).map((card) => {
            const curse = kindOf(card).type === "curse";
            return (
                <button
                    key={card}
                    type="button"
                    className={cn("jl-read", curse && "jl-torn")}
                    style={curse ? tornWide : undefined}
                    data-off={card === shown ? undefined : ""}
                    onClick={onOpen}
                >
                    <GameCard kind={kindOf(card)} wide />
                    <span className="jl-more">
                        <span className="jl-more-word">Read all</span>
                        <Maximize2 aria-hidden className="size-4" />
                        <span className="sr-only">Open full screen</span>
                    </span>
                </button>
            );
        })}
    </div>
);

export const CardPick = ({
    cards,
    chosen,
    count,
    title,
    empty,
    of,
    purpose,
    fixed = false,
    scrolls = false,
    className,
    onChange,
}: {
    cards: string[];
    /** In the order in which they were chosen. */
    chosen: string[];
    /** What is said of their number; "1 chosen" without. */
    count?: string;
    /** Of the full screen. */
    title?: string;
    empty?: string;
    of?: "draw" | "hand";
    purpose: Purpose;
    /** There is nothing to choose, only to read. */
    fixed?: boolean;
    /** The tray scrolls by itself, for very many. */
    scrolls?: boolean;
    className?: string;
    onChange: (chosen: string[]) => void;
}) => {
    const [touched, setTouched] = useState<string>();
    const [large, setLarge] = useState(false);
    if (cards.length === 0) return empty && <Note>{empty}</Note>;
    const { ask, Sign, Icon, mark, unmark } = PURPOSE[purpose];
    const shown = touched && cards.includes(touched) ? touched : cards[0];
    const cols = columns(cards.length);
    const said =
        count ?? (chosen.length ? `${chosen.length} chosen` : undefined);
    const toggle = (card: string) => {
        setTouched(card);
        if (fixed) return;
        onChange(
            chosen.includes(card)
                ? chosen.filter((c) => c !== card)
                : [...chosen, card],
        );
    };
    const placeOf = (card: string) =>
        purpose === "order" ? chosen.indexOf(card) + 1 : undefined;
    const tray = purpose === "discard" ? "discard" : of;
    const on = chosen.includes(shown);
    return (
        <div className="jl-choice" data-scrolls={scrolls || undefined}>
            <Tray of={tray} tabIndex={scrolls ? -1 : undefined}>
                <p className="jl-tray-title">
                    <Sign aria-hidden className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1">
                        {fixed ? "All of them are yours" : ask}
                    </span>
                    <span role="status" className="shrink-0 tabular-nums">
                        {!fixed && said}
                    </span>
                </p>
                <div
                    className={cn("jl-row", className)}
                    style={{ "--cols": cols } as CSSProperties}
                >
                    {cards.map((card, i) => (
                        <CardTile
                            key={card}
                            card={card}
                            nth={i}
                            chosen={chosen.includes(card)}
                            place={placeOf(card)}
                            purpose={purpose}
                            mini={cols > 3}
                            small={cols > 4}
                            onTap={() => toggle(card)}
                        />
                    ))}
                </div>
            </Tray>
            <Told cards={cards} shown={shown} onOpen={() => setLarge(true)} />
            {large && (
                <HeldCards
                    title={title ?? ask}
                    hand={cards.length > 12 ? undefined : cards}
                    kinds={cards.map(kindOf)}
                    at={cards.indexOf(shown)}
                    of={tray}
                    tile={(card) => ({
                        marked: chosen.includes(card),
                        place: placeOf(card),
                        purpose,
                        small: true,
                    })}
                    onAt={(i) => setTouched(cards[i])}
                    onClose={() => setLarge(false)}
                >
                    <p
                        role="status"
                        className="min-h-5 px-4 text-[13px] tabular-nums text-muted-foreground"
                    >
                        {!fixed && said}
                    </p>
                    <Pair className="mx-2">
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => setLarge(false)}
                        >
                            Back
                        </button>
                        {!fixed && (
                            <button
                                type="button"
                                className={
                                    on
                                        ? actionClass
                                        : purpose === "discard"
                                          ? discardClass
                                          : primaryClass
                                }
                                onClick={() => toggle(shown)}
                            >
                                {!on && (
                                    <Icon
                                        aria-hidden
                                        className="size-4 shrink-0"
                                    />
                                )}
                                {on ? unmark : mark}
                            </button>
                        )}
                    </Pair>
                </HeldCards>
            )}
        </div>
    );
};
