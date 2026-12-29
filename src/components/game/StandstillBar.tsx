/** In the list on top: a pause or rest which is on, or a rest soon to come. */
import { useStore } from "@nanostores/react";
import { CirclePause, Coffee } from "lucide-react";
import { useState } from "react";

import { actionClass } from "@/components/hider/styles";
import { cutRest, extendRest, resumeGame } from "@/lib/game/clock";
import { gameNow, second } from "@/lib/game/ledger";
import {
    formatClock,
    type GameClock,
    pauseAt,
    type Span,
} from "@/lib/game/model";
import { nextRest, timeText } from "@/lib/game/rests";
import { hider } from "@/lib/hider";
import { RANK } from "@/lib/topItems";
import { cn } from "@/lib/utils";

import { Top } from "./Top";

const SOON_MS = 15 * 60_000;

/** Counts for everybody, so the first tap only asks. */
const Sure = ({ label, onSure }: { label: string; onSure: () => void }) => {
    const [sure, setSure] = useState(false);
    return (
        <button
            type="button"
            className={cn(actionClass, "shrink-0 px-2 text-[13px]")}
            onClick={() => {
                setSure(!sure);
                if (sure) onSure();
            }}
            onBlur={() => setSure(false)}
        >
            {sure ? "Yes, for all" : label}
        </button>
    );
};

const lineOf = ({ kind, by, planned, to, from }: Span, now: number) => {
    if (kind === "move") return `New zone, ${formatClock(to! - now)} left`;
    const name = kind === "rest" ? "Rest" : "Paused";
    if (planned && to) return `${name}, ${formatClock(to - now)} left`;
    return `${name}${by ? ` by ${by}` : ""}, ${formatClock(now - from)}`;
};

export const StandstillBar = ({ clock }: { clock: GameClock }) => {
    useStore(second);
    const hiding = useStore(hider).enabled;
    const now = gameNow();
    if (clock.foundAt !== null) return null;
    const pause = pauseAt(clock, now);
    const moving = pause?.kind === "move";
    const next = nextRest(clock, now);
    // Seekers have the line which says that they are frozen
    if (moving && !hiding) return null;
    if (!pause && !(next && next.from - now <= SOON_MS)) return null;
    const rest = !pause || pause.kind === "rest";
    const Icon = rest ? Coffee : CirclePause;
    return (
        <div
            role="status"
            className={cn(
                "flex min-h-12 flex-wrap items-center gap-2 px-3 py-0.5",
                pause && "bg-primary text-primary-foreground",
            )}
        >
            <Top
                id="standstill"
                rank={pause ? RANK.standstill : RANK.restSoon}
                Icon={Icon}
                text={
                    pause
                        ? rest
                            ? "Rest"
                            : moving
                              ? "New zone"
                              : "Paused"
                        : "Rest soon"
                }
                end={
                    pause && !pause.to
                        ? formatClock(now - pause.from)
                        : formatClock((pause?.to ?? next!.from) - now)
                }
                tone={pause ? "ask" : undefined}
            />
            <Icon aria-hidden className="size-4 shrink-0" />
            <p className="min-w-0 flex-1 basis-32 text-[15px] font-semibold leading-tight tabular-nums">
                {pause
                    ? lineOf(pause, now)
                    : `Rest in ${formatClock(next!.from - now)}`}
                <span className="block text-[13px] font-normal">
                    {!pause
                        ? `Until ${timeText(next!.to!)}, for everybody`
                        : rest
                          ? pause.planned
                              ? `Until ${timeText(pause.to!)}. No planning`
                              : "No asking, answering or planning"
                          : moving
                            ? "Choose your new station"
                            : "No asking or answering"}
                </span>
            </p>
            <span className="ml-auto flex gap-2 text-foreground">
                {pause?.planned && (
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0 px-2 text-[13px]")}
                        onClick={() => extendRest(15)}
                    >
                        +15 min
                    </button>
                )}
                {pause ? (
                    <Sure
                        key="resume"
                        label={
                            rest
                                ? "End rest"
                                : moving
                                  ? "We are hidden"
                                  : "Go on"
                        }
                        onSure={resumeGame}
                    />
                ) : (
                    <Sure
                        key={next!.id}
                        label="Skip"
                        onSure={() => cutRest(next!.id!)}
                    />
                )}
            </span>
        </div>
    );
};
