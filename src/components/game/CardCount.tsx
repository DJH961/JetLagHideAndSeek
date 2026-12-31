import { Check, type LucideIcon, Skull } from "@/components/icons";
import { cn } from "@/lib/utils";

import { drawText, repeatText } from "./CardReminder";

type Cards = Parameters<typeof drawText>[0];

/** Width of a large card, and of the widest fan of them, in pixels. */
const LARGE = 80;
const FAN = 250;

/** A fan of card backs; the kept ones are raised and filled. Decoration. */
export const PlayingCards = ({
    cards,
    large = false,
}: {
    cards: Cards;
    large?: boolean;
}) => (
    <span
        aria-hidden
        className={cn(
            "flex shrink-0 items-end",
            large ? "px-4 pb-1 pt-7" : "px-2 pt-1.5",
        )}
    >
        {Array.from({ length: cards.draw }, (_, i) => {
            const kept = i < cards.keep;
            const turn = (i - (cards.draw - 1) / 2) * 8;
            return (
                <span
                    key={i}
                    style={{
                        transform: `rotate(${turn}deg) translateY(${kept ? "-18%" : "0"})`,
                        ...(large &&
                            i > 0 && {
                                marginLeft: Math.min(
                                    -10,
                                    (FAN - LARGE) / (cards.draw - 1) - LARGE,
                                ),
                            }),
                    }}
                    className={cn(
                        "flex origin-bottom items-center justify-center border shadow-sm",
                        large
                            ? "h-28 w-20 shrink-0 rounded-lg p-1.5"
                            : "-ml-1.5 h-7 w-5 rounded p-0.5 first:ml-0",
                        kept
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-muted-foreground bg-card",
                    )}
                >
                    <span
                        className={cn(
                            "flex size-full items-center justify-center rounded-[2px] border",
                            kept
                                ? "border-primary-foreground/60"
                                : "border-muted-foreground/60 bg-muted",
                        )}
                    >
                        {kept && (
                            <Check className={large ? "size-9" : "size-2.5"} />
                        )}
                    </span>
                </span>
            );
        })}
    </span>
);

/** The front of one card about to be played or lying on the table. Decoration. */
export const CardFace = ({
    icon: Icon,
    name,
    className,
}: {
    icon: LucideIcon;
    name?: string;
    className?: string;
}) => (
    <span
        aria-hidden
        className={cn(
            "flex h-28 w-20 shrink-0 rounded-lg bg-primary p-1.5 text-primary-foreground shadow-sm",
            className,
        )}
    >
        <span className="flex size-full flex-col items-center justify-center gap-1.5 rounded-[3px] border border-current/60">
            <Icon className="size-1/2" />
            {name && <span className="text-xs font-bold">{name}</span>}
        </span>
    </span>
);

/** A small purple card with the skull, in front of the name of a curse. */
export const CurseBadge = ({ className }: { className?: string }) => (
    <span
        aria-hidden
        className={cn(
            "flex h-7 w-6 shrink-0 items-center justify-center rounded bg-curse text-curse-foreground",
            className,
        )}
    >
        <Skull className="size-4" />
    </span>
);

/** The cards a question gives, drawn and in words. */
export const CardCount = ({ cards }: { cards: Cards }) => (
    <div
        role="img"
        aria-label={`You ${drawText(cards).toLowerCase()}. ${repeatText(cards)}`.trim()}
        className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-2"
    >
        <PlayingCards cards={cards} />
        <span aria-hidden className="text-[13px] font-semibold tabular-nums">
            Draw {cards.draw}, keep {cards.keep}
            {cards.times > 1 && (
                <b className="ml-1.5 text-[17px]">{cards.times}x</b>
            )}
        </span>
    </div>
);
