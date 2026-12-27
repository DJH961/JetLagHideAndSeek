import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

import { drawText, repeatText } from "./CardReminder";

type Cards = Parameters<typeof drawText>[0];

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
            large ? "gap-0 px-4 pt-4" : "px-2 pt-1.5",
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
                    }}
                    className={cn(
                        "flex origin-bottom items-center justify-center border shadow-sm",
                        large
                            ? "-ml-3 h-20 w-14 rounded-lg p-1.5 first:ml-0"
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
                            <Check className={large ? "size-6" : "size-2.5"} />
                        )}
                    </span>
                </span>
            );
        })}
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
