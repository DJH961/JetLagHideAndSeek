/** Puts the bonus minutes of a saved result right. */
import { type ReactNode, useState } from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { correctBonus } from "@/lib/game/clock";
import type { Result } from "@/lib/game/model";
import { gainMs } from "@/lib/game/model";
import { MINUTE } from "@/lib/game/rules";
import { cn } from "@/lib/utils";

import { Minutes } from "./ProposePenalty";

/** `children` stand beside the button. */
export const BonusFix = ({
    result,
    children,
}: {
    result: Result;
    children?: ReactNode;
}) => {
    const [minutes, setMinutes] = useState<number | null>(null);
    if (minutes === null) {
        return (
            <div className="flex gap-2">
                <button
                    type="button"
                    className={cn(actionClass, "text-[13px]")}
                    onClick={() =>
                        setMinutes(
                            Math.round(
                                (result.bonus - gainMs(result.gains)) /
                                    MINUTE /
                                    (result.factor ?? 1),
                            ),
                        )
                    }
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
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => {
                        correctBonus(result.id, minutes);
                        setMinutes(null);
                    }}
                >
                    Save bonus
                </button>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => setMinutes(null)}
                >
                    Cancel
                </button>
            </div>
        </div>
    );
};
