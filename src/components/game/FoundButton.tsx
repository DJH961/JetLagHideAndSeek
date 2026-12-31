/** Stops the clock when the hiders are found, after asking once. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import { RulesIcon } from "@/components/flow/RulesIcon";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { Flag } from "@/components/icons";
import { Sheet } from "@/components/share/parts";
import { found } from "@/lib/game/clock";
import { gameNow } from "@/lib/game/ledger";
import { hider } from "@/lib/hider";
import { cn } from "@/lib/utils";

export const FoundButton = ({
    className = cn(
        primaryClass,
        "shrink-0 px-6 max-[359px]:px-2 max-[359px]:text-[13px]",
    ),
    label,
}: {
    className?: string;
    /** In place of the usual word for seekers. */
    label?: string;
}) => {
    const hiding = useStore(hider).enabled;
    /** When it was tapped; the time stops there, not at the confirmation. */
    const [at, setAt] = useState<number | null>(null);
    return (
        <>
            <button
                type="button"
                className={className}
                onClick={() => setAt(Math.round(gameNow()))}
            >
                <Flag
                    aria-hidden
                    className="size-4 shrink-0 max-[359px]:hidden"
                />
                {hiding ? "They found me" : (label ?? "Found")}
            </button>
            {at !== null && (
                <Sheet label="Found" onDismiss={() => setAt(null)}>
                    <div className="flex items-center justify-between gap-2">
                        <h2 className="text-[17px] font-semibold">
                            {hiding
                                ? "Have they found you?"
                                : "Have the hiders been found?"}
                        </h2>
                        <RulesIcon section="endgame" />
                    </div>
                    <p className="text-[15px]">
                        Seen, and within 1.5 m. The clock stops for everybody.
                    </p>
                    <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => setAt(null)}
                        >
                            Not yet
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() => {
                                found(at);
                                setAt(null);
                            }}
                        >
                            Stop the clock
                        </button>
                    </div>
                </Sheet>
            )}
        </>
    );
};
