/** Puts the bonus minutes of a saved result right. */
import { type ReactNode, useState } from "react";

import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { correctBonus, shareOf } from "@/lib/game/clock";
import { raiseFlag } from "@/lib/game/flags";
import type { Result } from "@/lib/game/model";
import { gainMs } from "@/lib/game/model";
import { MINUTE } from "@/lib/game/rules";
import { cn } from "@/lib/utils";

import { Minutes } from "./ProposePenalty";

/** Cards worth a share of the hiding time, added up. */
export const Percent = ({
    value,
    onChange,
}: {
    value: number;
    onChange: (percent: number) => void;
}) => (
    <label className="flex items-center gap-2 text-[13px]">
        <span className="min-w-0 flex-1 text-balance">
            Percentage cards, of the hiding time
        </span>
        <input
            type="number"
            inputMode="numeric"
            min={0}
            className={cn(
                inputClass,
                "w-20 px-1 text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none",
            )}
            value={value === 0 ? "" : value}
            placeholder="0"
            onChange={(e) =>
                onChange(
                    Math.min(999, Math.max(0, Number(e.target.value) || 0)),
                )
            }
        />
        %
    </label>
);

/** `children` stand beside the button. */
export const BonusFix = ({
    result,
    children,
}: {
    result: Result;
    children?: ReactNode;
}) => {
    const [minutes, setMinutes] = useState<number | null>(null);
    const [percent, setPercent] = useState(0);
    if (minutes === null) {
        return (
            <div className="flex gap-2">
                <button
                    type="button"
                    className={cn(actionClass, "text-[13px]")}
                    onClick={() => {
                        setPercent(result.percent ?? 0);
                        setMinutes(
                            Math.round(
                                (result.bonus -
                                    gainMs(result.gains) -
                                    shareOf(result.hidden, result.percent)) /
                                    MINUTE /
                                    (result.factor ?? 1),
                            ),
                        );
                    }}
                >
                    Change bonus
                </button>
                {children}
            </div>
        );
    }
    return (
        <div className="flex flex-col gap-2">
            <Minutes
                label="Bonus minutes"
                value={minutes}
                onChange={setMinutes}
            />
            <Percent value={percent} onChange={setPercent} />
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => setMinutes(null)}
                >
                    Cancel
                </button>
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => {
                        correctBonus(result.id, minutes, percent);
                        raiseFlag(
                            `result-${result.id}`,
                            {
                                title: "Bonus of a result changed",
                                detail: result.team,
                            },
                            { always: true },
                        );
                        setMinutes(null);
                    }}
                >
                    Save bonus
                </button>
            </div>
        </div>
    );
};
