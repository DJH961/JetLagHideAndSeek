/** The page "Leaderboard": the best round of each team, and all their rounds. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import { EndGameOrShow } from "@/components/flow/FinalScreen";
import { actionClass } from "@/components/hider/styles";
import { Trash2 } from "@/components/icons";
import { ordinal, Plate } from "@/components/people/Plate";
import { Note } from "@/components/share/parts";
import {
    deleteResult,
    joinNames,
    resultTimes,
    savedResult,
} from "@/lib/game/clock";
import { raiseFlag } from "@/lib/game/flags";
import { bonusEntry, gameClock, results } from "@/lib/game/ledger";
import {
    bestResults,
    formatClock,
    gainMs,
    type GameClock,
    type Result,
} from "@/lib/game/model";
import { cn } from "@/lib/utils";

import { BonusFix } from "./BonusFix";
import { useClockText } from "./GameStrip";

const times = (
    r: Pick<Result, "hidden" | "bonus" | "gains" | "penalty" | "percent">,
) =>
    [
        `Hidden ${formatClock(r.hidden)}`,
        r.bonus > gainMs(r.gains) &&
            `bonus ${formatClock(r.bonus - gainMs(r.gains))}${r.percent ? ` (with ${r.percent}%)` : ""}`,
        ...(r.gains ?? []).map((g) => `+${g.minutes} min, ${g.reason}`),
        r.penalty > 0 && `deducted ${formatClock(r.penalty)}`,
    ]
        .filter(Boolean)
        .join(", ");

const DeleteButton = ({ id, team }: { id: string; team: string }) => {
    const [sure, setSure] = useState(false);
    return (
        <button
            type="button"
            className={cn(actionClass, "text-[13px]")}
            onClick={() => {
                if (!sure) return setSure(true);
                deleteResult(id);
                raiseFlag(
                    `result-${id}`,
                    { title: "Result deleted", detail: team },
                    { always: true },
                );
            }}
        >
            <Trash2 aria-hidden className="size-4" />
            {sure ? "Yes, delete" : "Delete"}
        </button>
    );
};

/** The round which runs, or is not saved yet, among the best times. */
const Progress = ({ clock, best }: { clock: GameClock; best: Result[] }) => {
    const { phase } = useClockText(clock);
    const typed = useStore(bonusEntry);
    if (phase === "hiding") return null;
    const over = phase === "found";
    const mine = typed?.round === clock.hidingFrom ? typed : null;
    const { hidden, total } = resultTimes(
        clock,
        mine?.minutes ?? 0,
        mine?.percent,
    );
    const time = over ? total : hidden;
    const place = 1 + best.filter((r) => r.total > time).length;
    return (
        <div className="mx-2 flex shrink-0 flex-col gap-1.5">
            <div className="px-1">
                <Note>
                    {over ? "Not saved yet" : "Hiding now"}, {place}
                    {ordinal(place)} so far
                </Note>
            </div>
            <Plate
                place={place}
                time={formatClock(time)}
                of={{
                    team: clock.team,
                    names: clock.hiders.map((h) => h.name).filter(Boolean),
                }}
            />
        </div>
    );
};

export const Results = () => {
    const all = useStore(results);
    const clock = useStore(gameClock);
    const [open, setOpen] = useState<string | null>(null);
    const best = bestResults(all);
    const saved = savedResult(clock, all);
    return (
        <>
            {!best.length && (
                <div className="px-4">
                    <Note>No round has been saved yet.</Note>
                </div>
            )}
            {best.length > 0 && (
                <ol
                    aria-label="Leaderboard"
                    className="mx-2 mt-1 flex shrink-0 flex-col gap-2"
                >
                    {best.map((top) => {
                        const { team, total } = top;
                        const rounds = all.filter((r) => r.team === team);
                        const shown = open === team;
                        return (
                            <li key={team}>
                                <Plate
                                    place={
                                        1 +
                                        best.filter((x) => x.total > total)
                                            .length
                                    }
                                    time={formatClock(total)}
                                    of={top}
                                    note={
                                        rounds.length > 1 &&
                                        `Best of ${rounds.length} rounds`
                                    }
                                    open={shown}
                                    onClick={() => setOpen(shown ? null : team)}
                                />
                                {shown &&
                                    rounds.map((r) => (
                                        <div
                                            key={r.id}
                                            className="flex flex-col gap-1 px-2 py-2"
                                        >
                                            <p className="break-words text-[15px] tabular-nums">
                                                {formatClock(r.total)},{" "}
                                                {joinNames(r.names) || team}
                                            </p>
                                            <Note>{times(r)}</Note>
                                            <BonusFix result={r}>
                                                <DeleteButton
                                                    id={r.id}
                                                    team={r.team}
                                                />
                                            </BonusFix>
                                        </div>
                                    ))}
                            </li>
                        );
                    })}
                </ol>
            )}
            {clock && !saved && <Progress clock={clock} best={best} />}
            {!clock && best.length > 0 && (
                <div className="mx-2 flex flex-col">
                    <EndGameOrShow />
                </div>
            )}
        </>
    );
};

/** "Ben 1:12:40" for the cell which opens it. */
export const useBestText = () => {
    const top = bestResults(useStore(results))[0];
    return top ? `${top.team} ${formatClock(top.total)}` : "None yet";
};
