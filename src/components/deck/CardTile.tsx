/** Cards on the table: opened with a tap, or chosen. */
import { useStore } from "@nanostores/react";
import type {
    ComponentProps,
    CSSProperties,
    MouseEvent,
    ReactNode,
} from "react";

import { Check, Hand, ListOrdered, Trash2 } from "@/components/icons";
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
export type Purpose = "keep" | "discard" | "order";
export const PURPOSE = {
    keep: {
        Icon: Check,
        word: "Keep",
        ask: "Tap what you keep",
        Sign: Hand,
        mark: "Keep this",
        unmark: "Do not keep",
    },
    discard: {
        Icon: Trash2,
        word: "Discard",
        ask: "Tap what you discard",
        Sign: Trash2,
        mark: "Discard this",
        unmark: "Do not discard",
    },
    order: {
        Icon: Check,
        word: "",
        ask: "Tap them in your order",
        Sign: ListOrdered,
        mark: "Put it next",
        unmark: "Take it out",
    },
};

export const CardTile = ({
    card,
    chosen,
    marked = chosen,
    purpose = "keep",
    place,
    nth = 0,
    fresh = false,
    mini = false,
    small = false,
    up = false,
    onTap,
}: {
    card: string;
    /** Absent where a tap does not choose. */
    chosen?: boolean;
    /** It says that it is chosen; absent where nothing is chosen. */
    marked?: boolean;
    purpose?: Purpose;
    /** Its place in an order, from 1; 0 while it has none. */
    place?: number;
    /** When it is dealt. */
    nth?: number;
    /** It came into the hand just now. */
    fresh?: boolean;
    mini?: boolean;
    /** So small that only a sign has room in the strip. */
    small?: boolean;
    /** The one which is shown large. */
    up?: boolean;
    onTap: (event: MouseEvent<HTMLButtonElement>) => void;
}) => {
    const name = useCardName()(card);
    const { Icon, word } = PURPOSE[purpose];
    let label = name;
    if (place) label = `${place}. ${name}`;
    else if (chosen !== undefined && word) label = `${word}: ${name}`;
    else if (marked) label = `${name}, ${word.toLowerCase()}`;
    // Inside its own shape, so that it covers nothing and nothing moves
    const strip = marked && (
        <span aria-hidden className="jl-foot" data-for={purpose}>
            {place || (
                <>
                    <Icon
                        className="-mt-[0.1em] size-[1.1em] shrink-0"
                        strokeWidth={2.75}
                    />
                    {!small && word}
                </>
            )}
        </span>
    );
    return (
        <button
            type="button"
            aria-pressed={chosen}
            aria-current={up || undefined}
            aria-label={label}
            data-for={marked === undefined ? undefined : purpose}
            data-marked={marked || undefined}
            onClick={onTap}
            className={cn(
                "jl-pick relative min-w-0 rounded focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring",
                fresh && "jl-new",
                up && "jl-up",
            )}
            style={{ "--nth": nth } as CSSProperties}
        >
            <GameCard
                kind={kindOf(card)}
                mini={mini}
                foot={marked === undefined ? undefined : strip || null}
            />
        </button>
    );
};

/** Up to four in a row, up to twelve in two, and never one alone in the last. */
export const columns = (count: number) => {
    if (count <= 4) return Math.max(3, count);
    if (count <= 12) return Math.max(3, Math.ceil(count / 2));
    return 4;
};

/** Three side by side, for cards which can be read. */
export const cardGrid = "grid grid-cols-3 gap-x-2.5 gap-y-3.5";

/** Red to draw from the deck, blue for the hand, dark and dashed to discard. */
export const Tray = ({
    of = "hand",
    className,
    children,
    ...rest
}: {
    of?: "draw" | "hand" | "discard";
    className?: string;
    children: ReactNode;
} & Pick<ComponentProps<"div">, "tabIndex" | "style">) => (
    <div className={cn("jl-tray", className)} data-tray={of} {...rest}>
        {children}
    </div>
);

/** The hand with its free places: up to eight in one row, so it is in sight. */
export const HandTray = ({
    count,
    next = 0,
    of,
    only = false,
    children,
}: {
    /** The cards which lie in it. */
    count: number;
    /** Places for those which are being chosen. */
    next?: number;
    of?: "draw" | "hand" | "discard";
    /** Without free places, in the middle. */
    only?: boolean;
    children: ReactNode;
}) => {
    const limit = useStore(handLimit);
    const room = Number.isFinite(limit) ? Math.max(0, limit - count) : 0;
    const free = only ? 0 : Math.max(room, next);
    const all = count + free;
    const cols = all > 6 && all <= 8 ? all : 6;
    return (
        <Tray
            of={of}
            className={cn("jl-hold", only && "justify-center")}
            style={{ "--cols": cols } as CSSProperties}
        >
            {children}
            {Array.from({ length: free }, (_, i) => (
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
