/** Cards on the table: opened with a tap, or chosen. */
import { useStore } from "@nanostores/react";
import { Check, Hand, Trash2 } from "lucide-react";
import { type CSSProperties, type MouseEvent, type ReactNode } from "react";

import { Note } from "@/components/share/parts";
import { handLimit, kindOf, minutesOf } from "@/lib/game/hiderDeck";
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

/** What becomes of the chosen ones; each has a look of its own. */
export type Purpose = "keep" | "discard";
const PURPOSE = {
    keep: { Icon: Check, word: "Keep", ask: "Tap what you keep", Sign: Hand },
    discard: {
        Icon: Trash2,
        word: "Discard",
        ask: "Tap what you discard",
        Sign: Trash2,
    },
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
            data-for={chosen === undefined ? undefined : purpose}
            onClick={onTap}
            className={cn(
                "jl-pick relative min-w-0 rounded focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring",
                fresh && "jl-new",
                up && "jl-up",
            )}
            style={{ "--nth": nth } as CSSProperties}
        >
            <GameCard kind={kindOf(card)} mini={mini} />
            {/* Below the card, as all of it has to be read. Its place is kept
                free, so that nothing moves with a tap */}
            {(chosen !== undefined || place !== undefined) && (
                <span
                    aria-hidden
                    className="jl-pick-word"
                    data-off={chosen || place ? undefined : ""}
                >
                    {place ?? (
                        <>
                            <Icon className="size-3.5 shrink-0" />
                            {word}
                        </>
                    )}
                </span>
            )}
        </button>
    );
};

/** Three side by side, for cards which can be read. */
export const cardGrid = "grid grid-cols-3 gap-x-2.5 gap-y-3.5";

/** Red to draw from the deck, blue for the hand, dark and dashed to discard. */
export const Tray = ({
    of = "hand",
    className,
    children,
}: {
    of?: "draw" | "hand" | "discard";
    className?: string;
    children: ReactNode;
}) => (
    <div className={cn("jl-tray", className)} data-tray={of}>
        {children}
    </div>
);

/** The hand with its free places: all six in one row, so it is in sight. */
export const HandTray = ({
    count,
    next = 0,
    children,
}: {
    /** The cards which lie in it. */
    count: number;
    /** Places for those which are being chosen. */
    next?: number;
    children: ReactNode;
}) => {
    const limit = useStore(handLimit);
    const free = Number.isFinite(limit) ? Math.max(0, limit - count) : 0;
    return (
        <Tray className="grid shrink-0 grid-cols-6 gap-1.5 !rounded-none !px-2 !py-2.5">
            {children}
            {Array.from({ length: Math.max(free, next) }, (_, i) => (
                <div
                    key={i}
                    aria-hidden
                    className="jl-slot"
                    data-next={i < next || undefined}
                />
            ))}
        </Tray>
    );
};

const PickTitle = ({ purpose }: { purpose: Purpose }) => {
    const { ask, Sign } = PURPOSE[purpose];
    return (
        <p className="jl-tray-title">
            <Sign aria-hidden className="size-4" />
            {ask}
        </p>
    );
};

export const CardPick = ({
    cards,
    chosen,
    empty,
    of,
    purpose,
    className = cardGrid,
    onChange,
}: {
    cards: string[];
    chosen: string[];
    empty?: string;
    of?: "draw" | "hand";
    purpose: Purpose;
    className?: string;
    onChange: (chosen: string[]) => void;
}) =>
    cards.length === 0 ? (
        empty && <Note>{empty}</Note>
    ) : (
        <Tray of={purpose === "discard" ? "discard" : of}>
            <PickTitle purpose={purpose} />
            <div className={className}>
                {cards.map((card, i) => (
                    <CardTile
                        key={card}
                        card={card}
                        nth={i}
                        chosen={chosen.includes(card)}
                        purpose={purpose}
                        onTap={() =>
                            onChange(
                                chosen.includes(card)
                                    ? chosen.filter((c) => c !== card)
                                    : [...chosen, card],
                            )
                        }
                    />
                ))}
            </div>
        </Tray>
    );
