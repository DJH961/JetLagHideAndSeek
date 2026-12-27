import { cn } from "@/lib/utils";

import { drawText, repeatText } from "./CardReminder";

/** The cards a question gives: one shape per card drawn, the kept ones filled. */
export const CardCount = ({
    cards,
}: {
    cards: Parameters<typeof drawText>[0];
}) => (
    <div
        role="img"
        aria-label={`You ${drawText(cards).toLowerCase()}. ${repeatText(cards)}`.trim()}
        className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-2"
    >
        <span aria-hidden className="flex shrink-0 pl-1.5">
            {Array.from({ length: cards.draw }, (_, i) => (
                <span
                    key={i}
                    className={cn(
                        "-ml-1.5 h-6 w-4 rounded-[3px] border-2 border-primary",
                        i < cards.keep
                            ? "bg-primary shadow-[0_0_0_1px_hsl(var(--background))]"
                            : "bg-background",
                    )}
                />
            ))}
        </span>
        <span aria-hidden className="text-[13px] font-semibold tabular-nums">
            Draw {cards.draw}, keep {cards.keep}
            {cards.times > 1 && (
                <b className="ml-1.5 text-[17px]">{cards.times}x</b>
            )}
        </span>
    </div>
);
