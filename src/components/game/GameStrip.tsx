import { useStore } from "@nanostores/react";
import {
    CirclePause,
    Flag,
    Hourglass,
    Timer,
    TriangleAlert,
} from "lucide-react";

import { CurseLine, CurseMark, useCurseLine } from "@/components/curses/Curses";
import { panel, panelSize } from "@/lib/appearance";
import { savedResult } from "@/lib/game/clock";
import { endScreen } from "@/lib/game/flow";
import {
    asks,
    gameClock,
    gameNow,
    houseRules,
    penalties,
    replies,
    results,
    second,
} from "@/lib/game/ledger";
import {
    deadlineOf,
    formatClock,
    type GameClock,
    hidingTime,
    isPaused,
    phaseOf,
    seekingFrom,
    timeLeft,
} from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { endgame } from "@/lib/share/endgame";
import { cn } from "@/lib/utils";

import { PenaltyPrompt } from "./ProposePenalty";
import { SpotBar } from "./SpotBar";
import { StandstillBar } from "./StandstillBar";

/** Phase and time of a running clock, as shown in the strip and the panel. */
export const useClockText = (clock: GameClock) => {
    // Ticks every second; the time itself is read fresh
    useStore(second);
    const $asks = useStore(asks);
    const $replies = useStore(replies);
    const $penalties = useStore(penalties);
    const rules = useStore(houseRules);
    const now = gameNow();
    const phase = phaseOf(clock, now);
    const paused = isPaused(clock, now) && phase !== "found";
    const { hidden } = hidingTime(
        clock,
        $asks,
        $replies,
        $penalties,
        now,
        rules,
    );
    // A held back answer was sent in time, so it never counts as late here
    const late =
        rules.clockStops !== false &&
        phase === "seeking" &&
        !paused &&
        $asks.some(
            (ask) =>
                now > deadlineOf(ask, clock) &&
                !$replies.some((r) => r.key === ask.key),
        );
    const text =
        phase === "found"
            ? `Found after ${formatClock(hidden)}`
            : paused
              ? phase === "seeking"
                  ? `Hidden ${formatClock(hidden)}, stopped`
                  : "Hiding time stopped"
              : phase === "hiding"
                ? `Hiding time ${formatClock(timeLeft(seekingFrom(clock), now, clock))} left`
                : `Hidden ${formatClock(hidden)}`;
    const Icon =
        phase === "found"
            ? Flag
            : paused
              ? CirclePause
              : late
                ? TriangleAlert
                : phase === "hiding"
                  ? Hourglass
                  : Timer;
    return { phase, paused, late, text, Icon };
};

const Strip = ({ clock }: { clock: GameClock }) => {
    const seeking = !useStore(hider).enabled;
    const banner = useStore(endgame).length > 0;
    const { phase, paused, late, text, Icon } = useClockText(clock);
    const saved = savedResult(clock, useStore(results));
    const over = phase === "found";
    const curses = useCurseLine();
    const cursed = curses === "line";
    return (
        <div
            className={cn(
                "relative z-[1040] shrink-0 border-b border-border bg-card text-card-foreground",
                // The banner above keeps clear of the notch already
                !banner && "pt-[env(safe-area-inset-top)]",
                over && "bg-primary text-primary-foreground",
            )}
        >
            <div className="flex">
                <button
                    type="button"
                    className={cn(
                        "flex h-9 min-w-0 flex-1 items-center justify-center gap-2 px-3 text-[15px] font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        // Joined by the curses, in one line
                        cursed && "h-11 max-w-[55%] flex-none",
                        curses === "mark" && "px-14",
                    )}
                    onClick={() => {
                        if (over) return endScreen.set("open");
                        panel.set("share");
                        panelSize.set("half");
                    }}
                >
                    <Icon aria-hidden className="size-4 shrink-0" />
                    <span className="truncate">
                        {over
                            ? saved
                                ? `Round over, ${formatClock(saved.total)}. Leaderboard`
                                : `Round over. ${text}`
                            : text}
                        {late &&
                            (cursed ? ", stopped" : ", stopped: answer late")}
                        {seeking && phase === "hiding" && !paused && (
                            <span className="font-normal">, then ask</span>
                        )}
                    </span>
                </button>
                {cursed && <CurseLine className="flex-1" />}
                {curses === "mark" && (
                    // Over the free end, so that the clock stays in the middle
                    <CurseMark
                        className={cn(
                            "absolute right-0",
                            over && "text-primary-foreground",
                        )}
                    />
                )}
            </div>
            <StandstillBar clock={clock} />
            <SpotBar />
            <PenaltyPrompt />
        </div>
    );
};

/** The game clock at the top of the map. */
export const GameStrip = () => {
    const clock = useStore(gameClock);
    return clock && <Strip clock={clock} />;
};
