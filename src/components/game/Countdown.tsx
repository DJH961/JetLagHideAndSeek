import { useStore } from "@nanostores/react";

import { Timer } from "@/components/icons";
import { asks, gameClock, second } from "@/lib/game/ledger";
import {
    answerLeft,
    formatClock,
    isBeforeRound,
    isPaused,
} from "@/lib/game/model";
import { cn } from "@/lib/utils";

/** The time left to answer a question, or how late the answer is. */
export const Countdown = ({
    askKey,
    className,
}: {
    askKey: number;
    className?: string;
}) => {
    const now = useStore(second);
    const clock = useStore(gameClock);
    const ask = useStore(asks).find((a) => a.key === askKey);
    // Questions from before there was a clock have no time
    if (!ask?.at || !now || isBeforeRound(ask, clock)) return null;
    // It starts once the question was sent
    if (ask.start === Infinity) return null;
    const left = answerLeft(ask, now, clock);
    const stopped = isPaused(clock, now);
    const late = left < 0;
    return (
        <span
            role="timer"
            className={cn(
                "inline-flex items-center gap-1 text-[15px] font-semibold tabular-nums",
                late && "text-destructive",
                className,
            )}
        >
            <Timer aria-hidden className="size-4 shrink-0" />
            {left === Infinity || (stopped && !late)
                ? "Paused"
                : late
                  ? `${formatClock(-left)} late`
                  : formatClock(left)}
        </span>
    );
};
