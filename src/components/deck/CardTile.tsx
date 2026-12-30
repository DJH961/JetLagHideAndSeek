/** Cards on the table: opened with a tap, or chosen. */
import { useStore } from "@nanostores/react";
import { Check } from "lucide-react";
import { type CSSProperties, type MouseEvent, type ReactNode } from "react";

import { Note } from "@/components/share/parts";
import { kindOf, minutesOf } from "@/lib/game/hiderDeck";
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

export const CardTile = ({
    card,
    chosen,
    place,
    nth = 0,
    fresh = false,
    onTap,
}: {
    card: string;
    /** Absent where cards are not chosen but opened. */
    chosen?: boolean;
    /** Its place in an order, from 1. */
    place?: number;
    /** When it is dealt. */
    nth?: number;
    /** It came into the hand just now. */
    fresh?: boolean;
    onTap: (event: MouseEvent<HTMLButtonElement>) => void;
}) => {
    const name = useCardName()(card);
    return (
        <button
            type="button"
            aria-pressed={chosen}
            aria-label={place ? `${place}. ${name}` : name}
            onClick={onTap}
            className={cn(
                "jl-pick relative min-w-0 rounded focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring",
                fresh && "jl-new",
            )}
            style={{ "--nth": nth } as CSSProperties}
        >
            <GameCard kind={kindOf(card)} />
            {(chosen || place) && (
                <span
                    aria-hidden
                    className="absolute -right-1 -top-1 flex size-7 items-center justify-center rounded-full border-2 border-white bg-[#1f2f3f] text-[13px] font-bold text-white"
                >
                    {place ?? <Check className="size-4" />}
                </span>
            )}
        </button>
    );
};

/** Three side by side, for cards which can be read. */
export const cardGrid = "grid grid-cols-3 gap-x-2.5 gap-y-3.5";

/** Red to draw from the deck, blue for the hand. */
export const Tray = ({
    of = "hand",
    className,
    children,
}: {
    of?: "draw" | "hand";
    className?: string;
    children: ReactNode;
}) => (
    <div className={cn("jl-tray", className)} data-tray={of}>
        {children}
    </div>
);

export const CardPick = ({
    cards,
    chosen,
    empty,
    of,
    className = cardGrid,
    onChange,
}: {
    cards: string[];
    chosen: string[];
    empty?: string;
    of?: "draw" | "hand";
    className?: string;
    onChange: (chosen: string[]) => void;
}) =>
    cards.length === 0 ? (
        empty && <Note>{empty}</Note>
    ) : (
        <Tray of={of}>
            <div className={className}>
                {cards.map((card, i) => (
                    <CardTile
                        key={card}
                        card={card}
                        nth={i}
                        chosen={chosen.includes(card)}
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
