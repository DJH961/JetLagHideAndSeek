/** Dice, a coin and a stopwatch for the curses which need one. */
import { persistentAtom } from "@nanostores/persistent";
import { useStore } from "@nanostores/react";
import { Dices, Pause, Play, RotateCcw } from "lucide-react";
import { useState } from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { gameNow, second, sizeNow } from "@/lib/game/ledger";
import { type Curse, formatClock } from "@/lib/game/model";
import { MINUTE } from "@/lib/game/rules";

import { Die } from "./Die";

const roll = () => 1 + Math.floor(Math.random() * 6);

const DICE: Record<
    string,
    { dice: number; says: (values: number[]) => string }
> = {
    "gambler-s-feet": {
        dice: 1,
        says: ([a]) => `Take ${a} ${a === 1 ? "step" : "steps"}`,
    },
    "jammed-door": {
        dice: 2,
        says: ([a, b]) => (a + b >= 7 ? "Go through" : "Wait, then try again"),
    },
    "impenetrable-fog": { dice: 1, says: ([a]) => `You rolled ${a}` },
};

const DiceTool = ({ card }: { card: string }) => {
    const { dice, says } = DICE[card];
    const [thrown, setThrown] = useState<{ n: number; values: number[] }>();
    return (
        <div className="flex items-center gap-3">
            <button
                type="button"
                className={primaryClass}
                onClick={() =>
                    setThrown({
                        n: (thrown?.n ?? 0) + 1,
                        values: Array.from({ length: dice }, roll),
                    })
                }
            >
                <Dices aria-hidden className="size-5" />
                Roll
            </button>
            {thrown && (
                <>
                    {thrown.values.map((value, i) => (
                        <Die key={`${thrown.n}-${i}`} value={value} />
                    ))}
                    <p
                        role="status"
                        className="min-w-0 flex-1 text-[17px] font-bold"
                    >
                        {says(thrown.values)}
                    </p>
                </>
            )}
        </div>
    );
};

/** Heads or tails, three right in a row; a miss means waiting. */
const CoinTool = () => {
    const [streak, setStreak] = useState(0);
    const [last, setLast] = useState("");
    const [waitUntil, setWaitUntil] = useState(0);
    const now = useStore(second) || gameNow();
    const size = useStore(sizeNow);
    const wait = { small: 1, medium: 3, large: 5 }[size] * MINUTE;
    const waiting = waitUntil > now;
    const call = (side: "Heads" | "Tails") => {
        const landed = Math.random() < 0.5 ? "Heads" : "Tails";
        setLast(landed);
        if (landed === side) return setStreak((n) => n + 1);
        setStreak(0);
        setWaitUntil(gameNow() + wait);
    };
    return (
        <div className="flex flex-col gap-2">
            <p role="status" className="text-[17px] font-bold tabular-nums">
                {waiting
                    ? `${last}. Wait ${formatClock(waitUntil - now)}`
                    : streak >= 3
                      ? "Three in a row"
                      : `${last ? `${last}. ` : ""}${streak} of 3`}
            </p>
            {streak < 3 && (
                <div className="flex gap-2 [&>button]:flex-1">
                    {(["Heads", "Tails"] as const).map((side) => (
                        <button
                            key={side}
                            type="button"
                            className={actionClass}
                            disabled={waiting}
                            onClick={() => call(side)}
                        >
                            {side}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

const MINUTES: Record<string, [number, number, number]> = {
    queue: [5, 5, 5],
    "curious-explorer": [10, 20, 30],
    "mediocre-travel-agent": [5, 5, 10],
};

/** Kept on the phone, so that it runs on while the app is closed. */
const watches = persistentAtom<
    Record<string, { spent: number; since: number | null }>
>("curseWatches", {}, { encode: JSON.stringify, decode: JSON.parse });

const Stopwatch = ({ curse }: { curse: Curse }) => {
    const all = useStore(watches);
    useStore(second);
    const size = useStore(sizeNow);
    const target =
        MINUTES[curse.card!][["small", "medium", "large"].indexOf(size)] *
        MINUTE;
    const { spent, since } = all[curse.id] ?? { spent: 0, since: null };
    const total = spent + (since === null ? 0 : gameNow() - since);
    const set = (next: { spent: number; since: number | null }) =>
        watches.set({ ...watches.get(), [curse.id]: next });
    return (
        <div className="flex items-center gap-2">
            <p
                role="timer"
                className="min-w-0 flex-1 text-2xl font-bold tabular-nums"
            >
                {formatClock(total)}
                <span className="ml-1 text-[15px] font-semibold">
                    {total >= target
                        ? "Time reached"
                        : `of ${formatClock(target)}`}
                </span>
            </p>
            <button
                type="button"
                className={primaryClass}
                aria-label={since === null ? "Start" : "Pause"}
                onClick={() =>
                    set(
                        since === null
                            ? { spent, since: gameNow() }
                            : { spent: total, since: null },
                    )
                }
            >
                {since === null ? (
                    <Play aria-hidden className="size-5" />
                ) : (
                    <Pause aria-hidden className="size-5" />
                )}
            </button>
            <button
                type="button"
                className={actionClass}
                aria-label="Start over"
                onClick={() => set({ spent: 0, since: null })}
            >
                <RotateCcw aria-hidden className="size-5" />
            </button>
        </div>
    );
};

export const CurseTools = ({ curse }: { curse: Curse }) => {
    const card = curse.card ?? "";
    if (DICE[card]) return <DiceTool card={card} />;
    if (card === "oracle") return <CoinTool />;
    if (MINUTES[card]) return <Stopwatch curse={curse} />;
    return null;
};
