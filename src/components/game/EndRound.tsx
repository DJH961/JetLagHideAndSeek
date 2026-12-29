/** Out of a running round, for whatever reason: asks how, then does it. */
import { useStore } from "@nanostores/react";
import { Flag } from "lucide-react";
import { useState } from "react";

import { useClockText } from "@/components/game/GameStrip";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { Sheet } from "@/components/share/parts";
import { endWithoutRound, stopRound } from "@/lib/game/clock";
import { finalScreen, newRound, setupScreen } from "@/lib/game/flow";
import type { GameClock } from "@/lib/game/model";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

type Way = "drop" | "count" | "over";

const EndSheet = ({
    clock,
    onClose,
}: {
    clock: GameClock;
    onClose: () => void;
}) => {
    const inRoom = !!useStore(room);
    const [way, setWay] = useState<Way | null>(null);
    const { phase, text } = useClockText(clock);
    const time = text.match(/\d+(:\d+)+/)?.[0];
    const ways: { id: Way; name: string; what: string; yes: string }[] = [
        {
            id: "drop",
            name: "Give up this round",
            what: "It does not count. A new round can start.",
            yes: "Give up round",
        },
        // Nobody has hidden yet while the hiding time runs
        ...(phase === "seeking"
            ? [
                  {
                      id: "count" as const,
                      name: "Count it until now",
                      what: `As if found now${time ? `, after ${time}` : ""}. Bonus cards and leaderboard follow.`,
                      yes: "Count and stop",
                  },
              ]
            : []),
        {
            id: "over",
            name: "End the whole game",
            what: "This round does not count. Straight to the final result.",
            yes: "End whole game",
        },
    ];
    const end = () => {
        if (way === "count") stopRound();
        else if (way === "drop") {
            newRound();
            if (inRoom) setupScreen.set("open");
        } else {
            endWithoutRound();
            finalScreen.set(true);
        }
        onClose();
    };
    return (
        <Sheet label="End game" onDismiss={onClose}>
            <h2 className="text-[17px] font-semibold">
                How do you want to end{inRoom ? ", for everyone" : ""}?
            </h2>
            <div
                role="radiogroup"
                aria-label="How to end"
                className="divide-y divide-border rounded-md border border-input"
            >
                {ways.map(({ id, name, what }) => (
                    <label
                        key={id}
                        className={cn(
                            "flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2",
                            way === id && "bg-accent text-accent-foreground",
                        )}
                    >
                        <input
                            type="radio"
                            name="end"
                            className="size-5 shrink-0 accent-primary"
                            checked={way === id}
                            onChange={() => setWay(id)}
                        />
                        <span className="min-w-0 leading-tight">
                            <span className="block text-[15px] font-semibold">
                                {name}
                            </span>
                            <span className="block text-[13px]">{what}</span>
                        </span>
                    </label>
                ))}
            </div>
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                <button type="button" className={actionClass} onClick={onClose}>
                    Keep playing
                </button>
                <button
                    type="button"
                    className={primaryClass}
                    disabled={!way}
                    onClick={end}
                >
                    {ways.find((w) => w.id === way)?.yes ?? "Choose one"}
                </button>
            </div>
        </Sheet>
    );
};

export const EndRoundButton = ({
    clock,
    className,
}: {
    clock: GameClock;
    className?: string;
}) => {
    const [asking, setAsking] = useState(false);
    return (
        <>
            <button
                type="button"
                className={cn(actionClass, className)}
                onClick={() => setAsking(true)}
            >
                <Flag aria-hidden className="size-4" />
                End game
            </button>
            {asking && (
                <EndSheet clock={clock} onClose={() => setAsking(false)} />
            )}
        </>
    );
};
