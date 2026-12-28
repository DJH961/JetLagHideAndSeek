/** The front of a card of the deck in the app. */
import { useStore } from "@nanostores/react";
import {
    Ban,
    Check,
    CircleOff,
    Clock,
    Copy,
    Footprints,
    Layers,
    type LucideIcon,
    Shuffle,
    Sparkles,
    Timer,
    Trash2,
} from "lucide-react";

import { Note } from "@/components/share/parts";
import { kindOf, minutesOf } from "@/lib/game/hiderDeck";
import { sizeNow } from "@/lib/game/ledger";
import { cn } from "@/lib/utils";

const POWERS: Record<string, LucideIcon> = {
    veto: Ban,
    randomize: Shuffle,
    duplicate: Copy,
    move: Footprints,
    "discard-me": Trash2,
};

const TYPES: Record<ReturnType<typeof kindOf>["type"], LucideIcon> = {
    bonus: Clock,
    power: Layers,
    curse: Sparkles,
    trap: Timer,
    nothing: CircleOff,
};

/** What a card is called where there is no picture. */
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
    onTap,
}: {
    card: string;
    /** Absent where cards are not chosen but opened. */
    chosen?: boolean;
    onTap: () => void;
}) => {
    const name = useCardName()(card);
    const { id, type } = kindOf(card);
    const Icon = POWERS[id] ?? TYPES[type];
    return (
        <button
            type="button"
            aria-pressed={chosen}
            onClick={onTap}
            className={cn(
                "relative flex h-28 min-w-0 flex-col items-center justify-center gap-1.5 rounded-lg border-2 bg-background p-1.5 text-center shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                chosen
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input hover:bg-accent",
            )}
        >
            {chosen && (
                <Check aria-hidden className="absolute right-1 top-1 size-4" />
            )}
            <Icon aria-hidden className="size-6 shrink-0" />
            <span
                lang="en"
                className={cn(
                    "w-full hyphens-auto break-words leading-tight",
                    type === "bonus"
                        ? "text-[17px] font-bold tabular-nums"
                        : "text-[13px] font-semibold",
                )}
            >
                {name}
            </span>
        </button>
    );
};

export const cardGrid = "grid grid-cols-3 gap-2";

export const CardPick = ({
    cards,
    chosen,
    empty,
    onChange,
}: {
    cards: string[];
    chosen: string[];
    empty?: string;
    onChange: (chosen: string[]) => void;
}) =>
    cards.length === 0 ? (
        empty && <Note>{empty}</Note>
    ) : (
        <div className={cardGrid}>
            {cards.map((card) => (
                <CardTile
                    key={card}
                    card={card}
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
    );
