import { useStore } from "@nanostores/react";
import {
    CirclePause,
    Flag,
    Hourglass,
    Timer,
    TriangleAlert,
} from "lucide-react";

import { CurseBanner } from "@/components/curses/Curses";
import { EndgameBanner, ZoneWarning } from "@/components/EndgameBanner";
import { LocationStrip, TeamStrip } from "@/components/GameNotices";
import { Safe } from "@/components/Safe";
import { SearchSlot } from "@/components/stations/EndgameBar";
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
import { topItems } from "@/lib/topItems";
import { cn } from "@/lib/utils";

import { AnswerTimer } from "./AnswerTimer";
import { PenaltyPrompt } from "./ProposePenalty";
import { RequestPrompt } from "./Requests";
import { SpotBar } from "./SpotBar";
import { StandstillBar } from "./StandstillBar";
import { TopRow } from "./Top";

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
            ? `${clock.stoppedBy === undefined ? "Found" : "Stopped"} after ${formatClock(hidden)}`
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

const ClockButton = ({
    clock,
    alone,
}: {
    clock: GameClock;
    alone: boolean;
}) => {
    const seeking = !useStore(hider).enabled;
    const { phase, paused, late, text, Icon } = useClockText(clock);
    const saved = savedResult(clock, useStore(results));
    const over = phase === "found";
    return (
        <button
            type="button"
            className={cn(
                "flex min-h-11 min-w-0 items-center gap-2 px-3 text-[15px] font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                alone ? "flex-1" : "max-w-[50%] shrink-0",
                over &&
                    "m-1 min-h-9 rounded-lg bg-primary text-primary-foreground",
            )}
            onClick={() => {
                if (over) return endScreen.set("open");
                panel.set("share");
                panelSize.set("half");
            }}
        >
            <Icon
                aria-hidden
                className={cn(
                    "size-[18px] shrink-0",
                    !late && !over && "text-muted-foreground",
                )}
            />
            {alone ? (
                <span className="truncate">
                    {over
                        ? saved
                            ? `Round over, ${formatClock(saved.total)}. Leaderboard`
                            : `Round over. ${text}`
                        : text}
                    {late && ", stopped: answer late"}
                    {seeking && phase === "hiding" && !paused && (
                        <span className="font-normal">, then ask</span>
                    )}
                </span>
            ) : (
                // The icon says the rest
                <span className="truncate">
                    <span className="sr-only">{text}</span>
                    <span aria-hidden>
                        {over
                            ? "Round over"
                            : (text.match(/\d+(:\d+)+( left)?/)?.[0] ??
                              "Stopped")}
                    </span>
                </span>
            )}
        </button>
    );
};

/** The row on top of the map; not there while there is nothing to say. */
export const GameStrip = ({ blocked }: { blocked: boolean }) => {
    const clock = useStore(gameClock);
    const items = useStore(topItems);
    return (
        <div
            className={cn(
                "relative z-[1040] shrink-0 bg-card text-card-foreground shadow-sm",
                (clock || items.length > 0) &&
                    "border-b border-border pt-[env(safe-area-inset-top)]",
            )}
        >
            <TopRow
                clock={(alone) =>
                    clock ? (
                        <ClockButton clock={clock} alone={alone} />
                    ) : (
                        alone && <span className="flex-1" />
                    )
                }
            >
                {/* In the order of the list; each only while it has something */}
                {!blocked && (
                    <>
                        <Safe>
                            <RequestPrompt />
                        </Safe>
                        <Safe>
                            <AnswerTimer top />
                        </Safe>
                    </>
                )}
                {clock && <PenaltyPrompt />}
                <Safe>
                    <ZoneWarning />
                    <EndgameBanner />
                </Safe>
                {clock && <StandstillBar clock={clock} />}
                {!blocked && (
                    <Safe>
                        <CurseBanner />
                    </Safe>
                )}
                {!blocked && <SearchSlot />}
                {!blocked && <TeamStrip />}
                {!blocked && <LocationStrip />}
                {clock && <SpotBar />}
            </TopRow>
        </div>
    );
};
