/**
 * The clock stands still for a late answer: why, and "Resume" beside it. For a
 * moment after that tap "Undo".
 */
import { useStore } from "@nanostores/react";

import { actionClass } from "@/components/hider/styles";
import { Play, TimerOff, Undo2 } from "@/components/icons";
import {
    resumeLate,
    stoppingNow,
    undoableResumes,
    undoResume,
} from "@/lib/game/lateClock";
import {
    asks,
    gameClock,
    gameNow,
    houseRules,
    replies,
    second,
} from "@/lib/game/ledger";
import { resumeOf, undoMs } from "@/lib/game/model";
import { numbers } from "@/lib/numbering";
import { RANK } from "@/lib/topItems";
import { cn } from "@/lib/utils";

import { Line, lineAction } from "./Line";
import { Top } from "./Top";

/** "Question 3 is", "questions 3 and 4 are". */
const nameOf = (list: (number | undefined)[]) => {
    const known = list.filter(Boolean);
    if (known.length < list.length || !known.length) {
        return list.length > 1
            ? `${list.length} questions are`
            : "a question is";
    }
    return known.length > 1
        ? `questions ${known.slice(0, -1).join(", ")} and ${known.at(-1)} are`
        : `question ${known[0]} is`;
};

const useLateClock = () => {
    useStore(second);
    useStore(gameClock);
    useStore(asks);
    useStore(replies);
    const rules = useStore(houseRules);
    const numberOf = useStore(numbers);
    const now = gameNow();
    const late = stoppingNow(now);
    const mine = undoableResumes(now);
    const name = (list: { key: number }[]) =>
        nameOf(list.map((x) => numberOf.get(x.key))).replace(/^./, (x) =>
            x.toUpperCase(),
        );
    if (late.length) {
        return {
            stopped: true,
            keys: late.map((x) => x.key),
            title: "Clock stopped",
            detail: `${name(late)} late`,
        };
    }
    if (!mine.length) return null;
    const left = undoMs(rules) - (now - Math.min(...mine.map((r) => r.at)));
    return {
        stopped: false,
        keys: mine.map((x) => x.key),
        title: "Clock runs again",
        detail: `${name(mine)} still open`,
        seconds: Math.ceil(left / 1000),
    };
};

const Button = ({
    seconds,
    className,
}: {
    /** To undo; else it resumes. */
    seconds?: number;
    className: string;
}) => {
    const { lateResume } = useStore(houseRules);
    // By the rulebook only the answer lets it run on
    if (seconds === undefined && lateResume === false) return null;
    return seconds === undefined ? (
        <button type="button" className={className} onClick={resumeLate}>
            <Play aria-hidden className="size-4 shrink-0" />
            Resume
        </button>
    ) : (
        <button type="button" className={className} onClick={undoResume}>
            <Undo2 aria-hidden className="size-4 shrink-0" />
            <span className="tabular-nums">Undo, {seconds} s</span>
        </button>
    );
};

/** In the Game tab, and with `askKey` on the late question itself. */
export const LateClock = ({
    askKey,
    className,
}: {
    askKey?: number;
    className?: string;
}) => {
    const state = useLateClock();
    const clock = useStore(gameClock);
    const ask = useStore(asks).find((a) => a.key === askKey);
    if (!state || (ask && !state.keys.includes(ask.key))) {
        // Resumed long ago, or by somebody else
        return ask && clock?.foundAt === null && resumeOf(ask, clock) ? (
            <p className={cn("text-[13px]", className)}>
                The clock runs on without the answer.
            </p>
        ) : null;
    }
    return (
        <div
            role="status"
            className={cn("flex items-center gap-2 text-[13px]", className)}
        >
            <TimerOff
                aria-hidden
                className={cn("size-4 shrink-0", !state.stopped && "hidden")}
            />
            <p className="min-w-0 flex-1 leading-tight">
                <span className="block font-semibold">{state.title}</span>
                <span className="block text-muted-foreground">
                    {state.detail}
                </span>
            </p>
            <Button
                seconds={state.seconds}
                className={cn(actionClass, "shrink-0")}
            />
        </div>
    );
};

/** In the list on top of the map. */
export const LateClockBar = () => {
    const state = useLateClock();
    if (!state) return null;
    const Icon = state.stopped ? TimerOff : Play;
    return (
        <>
            <Top
                id="late-clock"
                rank={RANK.lateClock}
                Icon={Icon}
                text={state.stopped ? "Clock stopped" : "Clock runs"}
                quiet={!state.stopped}
                about={state.keys.map((key) => `${key}-${state.stopped}`)}
            />
            <Line
                id="late-clock"
                Icon={Icon}
                title={state.title}
                detail={state.detail}
                action={
                    <Button seconds={state.seconds} className={lineAction} />
                }
            />
        </>
    );
};
