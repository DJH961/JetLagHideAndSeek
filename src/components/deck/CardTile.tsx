/** Cards on the table: opened with a tap, or chosen. */
import { useStore } from "@nanostores/react";
import { Check, Copy, type LucideIcon, Trash2 } from "lucide-react";
import {
    type CSSProperties,
    type MouseEvent,
    type ReactNode,
    useState,
} from "react";

import { Note } from "@/components/share/parts";
import { curseCard, taskText } from "@/lib/game/curses";
import {
    handLimit,
    kindId,
    kindOf,
    minutesOf,
    textOf,
} from "@/lib/game/hiderDeck";
import { sizeNow } from "@/lib/game/ledger";
import { cn } from "@/lib/utils";

import { GameCard } from "./GameCard";

/** What a card is called in a sentence. */
export const useCardName = () => {
    const size = useStore(sizeNow);
    return (card: string) => {
        const kind = kindOf(card);
        if (kind.type !== "bonus") return kind.name;
        return kind.percent
            ? `+${kind.percent}%`
            : `+${minutesOf(card, size)} min`;
    };
};

/** What becomes of the chosen ones; color, icon and word always go together. */
export type Purpose = "keep" | "discard" | "copy";
export const PURPOSE: Record<Purpose, { Icon: LucideIcon; word: string }> = {
    keep: { Icon: Check, word: "Keep" },
    discard: { Icon: Trash2, word: "Discard" },
    copy: { Icon: Copy, word: "Copy" },
};

export const CardTile = ({
    card,
    chosen,
    purpose = "keep",
    place,
    nth = 0,
    fresh = false,
    mini = false,
    up = false,
    onTap,
}: {
    card: string;
    /** Absent where cards are not chosen but opened. */
    chosen?: boolean;
    purpose?: Purpose;
    /** Its place in an order, from 1; 0 while it has none. */
    place?: number;
    /** When it is dealt. */
    nth?: number;
    /** It came into the hand just now. */
    fresh?: boolean;
    mini?: boolean;
    /** The one which is shown large. */
    up?: boolean;
    onTap: (event: MouseEvent<HTMLButtonElement>) => void;
}) => {
    const name = useCardName()(card);
    const { Icon, word } = PURPOSE[purpose];
    return (
        <button
            type="button"
            aria-pressed={chosen}
            aria-current={up || undefined}
            aria-label={
                place
                    ? `${place}. ${name}`
                    : chosen === undefined
                      ? name
                      : `${word}: ${name}`
            }
            data-for={
                chosen === undefined && place === undefined
                    ? undefined
                    : purpose
            }
            data-on={chosen || place || up ? "" : undefined}
            onClick={onTap}
            className={cn("jl-pick", fresh && "jl-new")}
            style={{ "--nth": nth } as CSSProperties}
        >
            <GameCard kind={kindOf(card)} mini={mini} />
            {/* In the corner which every card leaves free */}
            {(chosen !== undefined || place !== undefined) && (
                <span aria-hidden className="jl-badge">
                    {place
                        ? place
                        : chosen && <Icon strokeWidth={3} className="w-3/5" />}
                </span>
            )}
        </button>
    );
};

/** Three side by side. */
export const cardGrid = "grid grid-cols-3 gap-3";

/** Cards on their own ground. */
export const Tray = ({
    className,
    children,
}: {
    className?: string;
    children: ReactNode;
}) => <div className={cn("jl-tray", className)}>{children}</div>;

/** The hand with its free places: all six in one row, so it is in sight. */
export const HandTray = ({
    count,
    index = false,
    only = false,
    children,
}: {
    /** The cards which lie in it. */
    count: number;
    /** Without the free places. */
    only?: boolean;
    /** All of them in one row, without words: only to find one again. */
    index?: boolean;
    children: ReactNode;
}) => {
    const limit = useStore(handLimit);
    const free = Number.isFinite(limit) ? Math.max(0, limit - count) : 0;
    return (
        <div
            className="jl-hand"
            data-index={index || undefined}
            style={
                {
                    "--cols": index ? Math.max(6, Math.min(count, 10)) : 6,
                } as CSSProperties
            }
        >
            {children}
            {!index &&
                !only &&
                Array.from({ length: free }, (_, i) => (
                    <div key={i} aria-hidden className="jl-slot" />
                ))}
        </div>
    );
};

const costOf = (card: string) =>
    curseCard(kindId(card).replace(/^curse-/, ""))?.cost;

/**
 * What the card touched last does. As high as the longest text of all, which
 * lie behind it unseen, so that nothing moves from card to card.
 */
export const CardText = ({
    cards,
    card,
    hint = "Tap a card to choose it and to read what it does.",
}: {
    cards: string[];
    card?: string;
    hint?: string;
}) => {
    const nameOf = useCardName();
    const size = useStore(sizeNow);
    const kinds = [...new Map(cards.map((c) => [kindId(c), c])).values()];
    return (
        <div aria-live="polite" className="jl-text">
            <p data-off={card ? "" : undefined}>
                <span className="text-muted-foreground">{hint}</span>
            </p>
            {kinds.map((c) => {
                const cost = costOf(c);
                return (
                    <p
                        key={c}
                        data-off={
                            card && kindId(card) === kindId(c) ? undefined : ""
                        }
                    >
                        <b>{nameOf(c)}</b>
                        <span>{textOf(c)}</span>
                        {cost && (
                            <span className="text-muted-foreground">
                                To play it: {taskText(cost, size)}
                            </span>
                        )}
                    </p>
                );
            })}
        </div>
    );
};

/** Icon and headline say whether cards come or go, the right side how many. */
export const PickHead = ({
    purpose,
    title,
    count,
    sub,
}: {
    purpose: Purpose;
    title: string;
    /** "1 of 2 chosen". */
    count?: string;
    sub?: ReactNode;
}) => {
    const { Icon } = PURPOSE[purpose];
    return (
        <div className="jl-head" data-for={purpose}>
            <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <h3 className="text-[17px] font-semibold leading-6">
                        {title}
                    </h3>
                    {count && (
                        <p
                            role="status"
                            className="text-[13px] font-semibold tabular-nums"
                        >
                            {count}
                        </p>
                    )}
                </div>
                {sub && (
                    <p className="text-[13px] leading-[18px] text-muted-foreground">
                        {sub}
                    </p>
                )}
            </div>
        </div>
    );
};

/** Up to three in a row, 2 x 2, 3 x 2, then four in a row. */
const columns = (count: number) =>
    count <= 3 ? Math.max(1, count) : count === 4 ? 2 : count <= 6 ? 3 : 4;
/** More than this many only fit with scrolling, a whole row at a time. */
const IN_SIGHT = 12;

/** Cards as large as the free place allows, or in a sheet of a fixed size. */
export const CardTable = ({
    cards,
    fit = false,
    className,
    children,
}: {
    cards: string[];
    fit?: boolean;
    className?: string;
    children: (card: string, nth: number) => ReactNode;
}) => {
    const cols = fit ? columns(cards.length) : cards.length < 4 ? 3 : 4;
    const rows = Math.ceil(cards.length / cols);
    return (
        <div
            className={fit ? "jl-fit" : "jl-lay"}
            data-many={fit && cards.length > IN_SIGHT ? "" : undefined}
            data-few={cards.length <= 3 ? "" : undefined}
            style={{ "--cols": cols, "--rows": rows } as CSSProperties}
        >
            <div className={cn("jl-cards", className)}>
                {cards.map(children)}
            </div>
        </div>
    );
};

/** Choosing within a sheet, for the price of a curse. */
export const CardPick = ({
    cards,
    chosen,
    empty,
    purpose,
    onChange,
}: {
    cards: string[];
    chosen: string[];
    empty?: string;
    purpose: Purpose;
    onChange: (chosen: string[]) => void;
}) => {
    const [touched, setTouched] = useState<string>();
    if (cards.length === 0) return empty ? <Note>{empty}</Note> : null;
    return (
        <div className="flex flex-col gap-3">
            <PickHead
                purpose={purpose}
                title={`Tap what you ${purpose}`}
                count={`${chosen.length} of ${cards.length} chosen`}
            />
            <CardTable cards={cards}>
                {(card, i) => (
                    <CardTile
                        key={card}
                        card={card}
                        nth={i}
                        chosen={chosen.includes(card)}
                        purpose={purpose}
                        onTap={() => {
                            setTouched(card);
                            onChange(
                                chosen.includes(card)
                                    ? chosen.filter((c) => c !== card)
                                    : [...chosen, card],
                            );
                        }}
                    />
                )}
            </CardTable>
            <CardText cards={cards} card={touched} />
        </div>
    );
};
