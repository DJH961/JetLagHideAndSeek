/** The page "Results": the best round of each team, and all their rounds. */
import { useStore } from "@nanostores/react";
import { Fragment, useState } from "react";

import { EndGameOrShow } from "@/components/flow/FinalScreen";
import { actionClass } from "@/components/hider/styles";
import { Trash2 } from "@/components/icons";
import { Note } from "@/components/share/parts";
import { Row, Rows } from "@/components/tabs/parts";
import { deleteResult, joinNames } from "@/lib/game/clock";
import { raiseFlag } from "@/lib/game/flags";
import { gameClock, results } from "@/lib/game/ledger";
import {
    bestResults,
    formatClock,
    gainMs,
    type Result,
} from "@/lib/game/model";
import { cn } from "@/lib/utils";

import { BonusFix } from "./BonusFix";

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

export const Results = () => {
    const all = useStore(results);
    const running = !!useStore(gameClock);
    const [open, setOpen] = useState<string | null>(null);
    if (!all.length) {
        return (
            <div className="px-4">
                <Note>No round has been saved yet.</Note>
            </div>
        );
    }
    const best = bestResults(all);
    return (
        <>
            <Rows label="Results">
                {best.map(({ team, total }) => {
                    const rounds = all.filter((r) => r.team === team);
                    const shown = open === team;
                    return (
                        <Fragment key={team}>
                            <Row
                                strong
                                lead={
                                    <span className="w-5 shrink-0 text-center text-[15px] font-semibold tabular-nums">
                                        {1 +
                                            best.filter((x) => x.total > total)
                                                .length}
                                    </span>
                                }
                                title={team}
                                hint={
                                    rounds.length > 1
                                        ? `Best of ${rounds.length} rounds`
                                        : undefined
                                }
                                value={
                                    <span className="text-[15px] font-semibold text-foreground">
                                        {formatClock(total)}
                                    </span>
                                }
                                arrow={shown ? "up" : "down"}
                                onClick={() => setOpen(shown ? null : team)}
                            />
                            {shown &&
                                rounds.map((r) => (
                                    <div
                                        key={r.id}
                                        className="flex flex-col gap-1 bg-background px-4 py-2"
                                    >
                                        <p className="text-[15px] tabular-nums">
                                            {formatClock(r.total)}
                                            {r.names.length > 0 &&
                                                `, ${joinNames(r.names)}`}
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
                        </Fragment>
                    );
                })}
            </Rows>
            {!running && (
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
