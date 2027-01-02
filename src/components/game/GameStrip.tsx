import { useStore } from "@nanostores/react";

import { CurseBanner } from "@/components/curses/Curses";
import { EndgameBanner, ZoneWarning } from "@/components/EndgameBanner";
import { LocationStrip, TeamStrip } from "@/components/GameNotices";
import {
    ChevronRight,
    CirclePause,
    Flag,
    Hourglass,
    Timer,
    TriangleAlert,
} from "@/components/icons";
import { peopleOf } from "@/components/people/Plate";
import { Portrait } from "@/components/people/Portrait";
import { Safe } from "@/components/Safe";
import { SearchSlot } from "@/components/stations/EndgameBar";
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
    formatClock,
    type GameClock,
    hidingTime,
    isPaused,
    phaseOf,
    seekingFrom,
    stoppingAsks,
    timeLeft,
} from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { openPage } from "@/lib/panelPages";
import { looks } from "@/lib/portraits";
import { topItems } from "@/lib/topItems";
import { cn } from "@/lib/utils";

import { AnswerTimer } from "./AnswerTimer";
import { LateClockBar } from "./LateClock";
import { PenaltyPrompt } from "./ProposePenalty";
import { RequestPrompt } from "./Requests";
import { SpotBar } from "./SpotBar";
import { StandstillBar } from "./StandstillBar";
import { type BarSize, TopRow } from "./Top";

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
    const late = stoppingAsks(clock, $asks, $replies, now, rules).length > 0;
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

/** The pictures of those who hide, for whom there is one. */
const Hiding = ({
    clock,
    crowded,
    picture,
}: {
    clock: GameClock;
    crowded: boolean;
    picture: string;
}) => {
    const all = useStore(looks);
    const people = peopleOf({
        team: clock.team,
        names: clock.hiders.map((h) => h.name).filter(Boolean),
    });
    return people
        .filter((name) => all[name]?.picture)
        .slice(0, 2)
        .map((name, i) => (
            <Portrait
                key={i}
                name={name}
                // Next to several other things a small phone has no room
                className={cn(
                    "rounded-none",
                    picture,
                    crowded && "max-[374px]:hidden",
                )}
            />
        ));
};

/** The plate of the clock: the plate, the time alone, and with words below. */
const PLATE = {
    large: {
        row: "min-h-14",
        plate: "h-11",
        picture: "size-11",
        time: "text-[32px] leading-none",
        above: "text-[24px] leading-[23px]",
        state: "text-[14px]",
    },
    middle: {
        row: "min-h-12",
        plate: "h-9",
        picture: "size-9",
        time: "text-[25px] leading-none",
        above: "text-[19px] leading-[18px]",
        state: "text-[13px]",
    },
    small: {
        row: "min-h-11",
        plate: "h-8",
        picture: "size-8",
        time: "text-[22px] leading-none",
        above: "text-[17px] leading-[16px]",
        state: "text-[12px]",
    },
} satisfies Record<BarSize, Record<string, string>>;

/** That it is endgame, beside the clock: small, but always in the same place. */
const EndgameSign = () => (
    <span
        role="img"
        aria-label="Endgame"
        className="-ml-1 flex size-8 shrink-0 items-center justify-center rounded-[4px] border border-border bg-secondary"
    >
        <Flag aria-hidden className="size-[18px]" />
    </span>
);

const ClockButton = ({
    clock,
    alone,
    crowded,
    size,
    endgame,
}: {
    clock: GameClock;
    alone: boolean;
    crowded: boolean;
    size: BarSize;
    endgame: boolean;
}) => {
    const look = PLATE[size];
    const seeking = !useStore(hider).enabled;
    const { phase, paused, late, text, Icon } = useClockText(clock);
    const saved = savedResult(clock, useStore(results));
    const over = phase === "found";
    const time = text.match(/\d+(:\d+)+/)?.[0];
    // Below the time, whenever it is not simply running
    const state = over
        ? "Round over"
        : paused
          ? "Paused"
          : late
            ? "Stopped"
            : phase === "hiding"
              ? "Left to hide"
              : null;
    const more = over
        ? saved
            ? "Leaderboard"
            : `${clock.stoppedBy === undefined ? "Found" : "Stopped"}, see result`
        : late
          ? "Answer late"
          : paused
            ? "Hiding time stopped"
            : phase === "hiding"
              ? seeking && "Then you ask"
              : "No open question";
    return (
        <button
            type="button"
            className={cn(
                "flex min-w-0 items-center gap-2.5 pl-2 pr-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                look.row,
                alone ? "flex-1" : "shrink-0",
            )}
            onClick={() => {
                if (over) return endScreen.set("open");
                openPage("share", undefined, "half");
            }}
        >
            <span className="sr-only">
                {over && "Round over. "}
                {over && saved
                    ? `${formatClock(saved.total)}. Leaderboard`
                    : text}
                {late && ", stopped: answer late"}
            </span>
            <span
                aria-hidden
                className={cn(
                    "jl-white flex shrink-0 items-stretch overflow-hidden rounded-[4px]",
                    look.plate,
                )}
            >
                <Hiding
                    clock={clock}
                    crowded={crowded}
                    picture={look.picture}
                />
                <span className="flex flex-col justify-center px-1.5 font-clock">
                    {(time || !state) && (
                        <span className={state ? look.above : look.time}>
                            {over && saved ? formatClock(saved.total) : time}
                        </span>
                    )}
                    {state && (
                        <span
                            className={cn(
                                "flex items-center gap-1 whitespace-nowrap leading-[12px]",
                                time ? look.state : "text-[16px]",
                            )}
                        >
                            <Icon className="size-3 shrink-0" />
                            {state}
                        </span>
                    )}
                </span>
                <span className="w-1 bg-[#EE353D]" />
            </span>
            {endgame && <EndgameSign />}
            {alone && more && (
                <span
                    aria-hidden
                    className="flex min-w-0 items-center gap-1 text-[15px] font-semibold"
                >
                    <span className="truncate">{more}</span>
                    {over && <ChevronRight className="size-4 shrink-0" />}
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
                clock={(alone, crowded, size, endgame) =>
                    clock ? (
                        <ClockButton
                            clock={clock}
                            alone={alone}
                            crowded={crowded}
                            size={size}
                            endgame={endgame}
                        />
                    ) : (
                        <>
                            {endgame && (
                                <span className="flex items-center pl-3">
                                    <EndgameSign />
                                </span>
                            )}
                            {alone && <span className="flex-1" />}
                        </>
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
                            <AnswerTimer />
                        </Safe>
                    </>
                )}
                {clock && <PenaltyPrompt />}
                <Safe>
                    <ZoneWarning />
                    <EndgameBanner />
                </Safe>
                {clock && <StandstillBar clock={clock} />}
                {clock && <LateClockBar />}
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
