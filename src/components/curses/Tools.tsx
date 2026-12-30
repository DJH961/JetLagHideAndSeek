/**
 * Dice, coin, clocks, counters and lists for the curses which need them, as
 * said in `curseSpecs.ts`. They stand the same on every phone.
 */
import { useStore } from "@nanostores/react";
import { Dices, Minus, Pause, Play, Plus, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";

import {
    actionClass,
    boxClass,
    checkClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { clockTime } from "@/components/photo/util";
import { Note } from "@/components/share/parts";
import { secrets } from "@/lib/game/curseEffects";
import { lift, markDone, setTools } from "@/lib/game/curses";
import { forSize, specOf, type Tool, WORDS } from "@/lib/game/curseSpecs";
import {
    hangmanWait,
    MAX_WRONG,
    plainWord,
    setWord,
    WORD_LENGTH,
} from "@/lib/game/hangman";
import {
    gameClock,
    gameNow,
    hidesAlone,
    second,
    sizeNow,
} from "@/lib/game/ledger";
import { after, type Curse, formatClock, overlap } from "@/lib/game/model";
import { MINUTE } from "@/lib/game/rules";
import { watchTime } from "@/lib/game/travelAgent";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { Die, DieInput } from "./Die";

export const rollDie = () => 1 + Math.floor(Math.random() * 6);

const big = "text-2xl font-bold tabular-nums";
const pausesNow = () => gameClock.get()?.pauses ?? [];
const paused = (from: number) =>
    overlap(pausesNow(), from, Math.max(from, gameNow()));

interface Props<T extends Tool["type"]> {
    curse: Curse;
    hiding: boolean;
    tool: Extract<Tool, { type: T }>;
}

const num = (curse: Curse, key: string) => Number(curse.tools?.[key] ?? 0);

/* Dice */

const SAYS: Record<string, (sum: number) => string> = {
    "gambler-s-feet": (n) => `Take ${n} ${n === 1 ? "step" : "steps"}`,
    "jammed-door": (n) =>
        n >= 7 ? `${n}: go through` : `${n}: this door stays shut`,
};

const DOOR = "door-";
export const DOOR_WAIT = { small: 5, medium: 10, large: 15 };

const DiceTool = ({ curse, hiding, tool }: Props<"dice">) => {
    const now = useStore(second) || gameNow();
    const size = useStore(sizeNow);
    const doors = curse.card === "jammed-door";
    const waits = Object.keys(curse.tools ?? {})
        .filter((key) => doors && key.startsWith(DOOR))
        .map((key) => ({
            key,
            until: after(
                Number(key.slice(DOOR.length)),
                DOOR_WAIT[size] * MINUTE,
                pausesNow(),
            ),
        }))
        .filter(({ until }) => until > now);
    const [entered, setEntered] = useState<number[] | null>(null);
    const thrown = String(curse.tools?.rolled ?? "")
        .split(",")
        .filter(Boolean)
        .map(Number);
    const count = num(curse, "rolls");
    // The same on every phone, whether the app rolled or a real die
    const roll = (values: number[], typed: boolean) => {
        setEntered(null);
        const old = Object.keys(curse.tools ?? {}).filter(
            (key) => key.startsWith(DOOR) && !waits.some((w) => w.key === key),
        );
        const shut = doors && values[0] + values[1] < 7;
        setTools(curse.id, {
            rolled: values.join(),
            rolls: count + 1,
            rolledBy: room.get()?.name ?? "",
            typed: typed ? 1 : 0,
            ...(shut && {
                ...Object.fromEntries(old.map((key) => [key, undefined])),
                [`${DOOR}${Math.round(gameNow())}`]: 1,
            }),
        });
    };
    if (hiding && !waits.length && !thrown.length) return null;
    const sum = thrown.reduce((a, b) => a + b, 0);
    const by = curse.tools?.rolledBy;
    return (
        <div className="flex flex-col gap-2">
            {thrown.length > 0 && (
                <div className="flex items-center gap-3">
                    {thrown.map((value, i) => (
                        <Die key={`${count}-${i}`} value={value} />
                    ))}
                    <p
                        role="status"
                        className="min-w-0 flex-1 text-[17px] font-bold leading-tight"
                    >
                        {(SAYS[curse.card!] ?? String)(sum)}
                        {by && (
                            <span className="block text-[13px] font-normal text-muted-foreground">
                                {curse.tools?.typed ? "Entered" : "Rolled"} by{" "}
                                {by}
                            </span>
                        )}
                    </p>
                </div>
            )}
            {!hiding && entered && (
                <DieInput
                    key={entered.length}
                    label={
                        tool.dice > 1
                            ? `Die ${entered.length + 1} of ${tool.dice} showed`
                            : "Your die showed"
                    }
                    onPick={(value) => {
                        const values = [...entered, value];
                        if (values.length < tool.dice) setEntered(values);
                        else roll(values, true);
                    }}
                />
            )}
            {!hiding && (
                <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => setEntered(entered ? null : [])}
                    >
                        {entered ? "Cancel" : "Enter a real roll"}
                    </button>
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={() =>
                            roll(
                                Array.from({ length: tool.dice }, rollDie),
                                false,
                            )
                        }
                    >
                        <Dices aria-hidden className="size-5" />
                        Roll
                    </button>
                </div>
            )}
            {waits.map(({ key, until }, i) => (
                <p key={key} className="text-[15px] tabular-nums">
                    {waits.length > 1 ? `Door ${i + 1}` : "That door"}: again in{" "}
                    <b>{formatClock(until - now)}</b>
                </p>
            ))}
        </div>
    );
};

/* Coin */

export const COIN_WAIT = { small: 1, medium: 3, large: 5 };

const CoinTool = ({ curse, hiding }: Props<"coin">) => {
    const now = useStore(second) || gameNow();
    const size = useStore(sizeNow);
    const streak = num(curse, "streak");
    const last = curse.tools?.last;
    const missed = num(curse, "missedAt");
    const until = missed
        ? after(missed, COIN_WAIT[size] * MINUTE, pausesNow())
        : 0;
    const waiting = until > now;
    const [real, setReal] = useState(false);
    const call = (side: "Heads" | "Tails") => {
        const landed = Math.random() < 0.5 ? "Heads" : "Tails";
        count(landed === side, landed);
    };
    const count = (right: boolean, landed: string) => {
        setReal(false);
        setTools(curse.id, {
            last: landed,
            streak: right ? streak + 1 : 0,
            missedAt: right ? 0 : Math.round(gameNow()),
        });
    };
    return (
        <div className="flex flex-col gap-2">
            <p role="status" className="text-[17px] font-bold tabular-nums">
                {last && `${last}. `}
                {waiting
                    ? `Wait ${formatClock(until - now)}`
                    : streak >= 3
                      ? "Three in a row"
                      : `${streak} of 3 right`}
            </p>
            {!hiding && streak < 3 && (
                <>
                    <p className="text-[13px]">
                        {real
                            ? "Was the call right?"
                            : "Call it, the app flips the coin"}
                    </p>
                    <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                        {real ? (
                            <>
                                <Side
                                    text="Wrong"
                                    off={waiting}
                                    onTap={() => count(false, "Wrong")}
                                />
                                <Side
                                    text="Right"
                                    off={waiting}
                                    onTap={() => count(true, "Right")}
                                />
                            </>
                        ) : (
                            (["Heads", "Tails"] as const).map((side) => (
                                <Side
                                    key={side}
                                    text={side}
                                    off={waiting}
                                    onTap={() => call(side)}
                                />
                            ))
                        )}
                    </div>
                    <button
                        type="button"
                        className={cn(actionClass, "text-[13px]")}
                        disabled={waiting}
                        onClick={() => setReal(!real)}
                    >
                        {real ? "Flip in the app" : "We flipped a real coin"}
                    </button>
                </>
            )}
        </div>
    );
};

const Side = ({
    text,
    off,
    onTap,
}: {
    text: string;
    off: boolean;
    onTap: () => void;
}) => (
    <button
        type="button"
        className={actionClass}
        disabled={off}
        onClick={onTap}
    >
        {text}
    </button>
);

/* Clocks */

/** Starts, stops and clears a clock for everybody. */
export const Clock = ({
    curse,
    target,
    label,
    hiding,
}: {
    curse: Curse;
    /** In milliseconds; 0 to only count. */
    target: number;
    label: string;
    hiding: boolean;
}) => {
    useStore(second);
    useStore(gameClock);
    const { running, ms } = watchTime(curse.tools, gameNow(), paused);
    const reached = target > 0 && ms >= target;
    useEffect(() => {
        if (reached && running && !hiding) navigator.vibrate?.([300, 100, 300]);
    }, [reached]);
    return (
        <div className="flex items-center gap-2">
            <p
                role="timer"
                className="min-w-0 flex-1 text-[13px] text-muted-foreground"
            >
                {label}
                <span className={cn("block text-foreground", big)}>
                    {formatClock(ms)}
                    {target > 0 && (
                        <span className="ml-1 text-[15px] font-semibold">
                            {reached
                                ? "Time reached"
                                : `of ${formatClock(target)}`}
                        </span>
                    )}
                </span>
            </p>
            {!hiding && (
                <>
                    <button
                        type="button"
                        className={primaryClass}
                        aria-label={running ? "Stop" : "Start"}
                        onClick={() =>
                            setTools(
                                curse.id,
                                running
                                    ? { since: 0, spent: Math.round(ms) }
                                    : {
                                          since: Math.round(gameNow()),
                                          spent: Math.round(ms),
                                      },
                            )
                        }
                    >
                        {running ? (
                            <Pause aria-hidden className="size-5" />
                        ) : (
                            <Play aria-hidden className="size-5" />
                        )}
                    </button>
                    <button
                        type="button"
                        className={actionClass}
                        aria-label="Start over"
                        disabled={ms === 0}
                        onClick={() =>
                            setTools(curse.id, { since: 0, spent: 0 })
                        }
                    >
                        <RotateCcw aria-hidden className="size-5" />
                    </button>
                </>
            )}
        </div>
    );
};

const WatchTool = ({ curse, hiding, tool }: Props<"watch">) => {
    const size = useStore(sizeNow);
    const target = tool.minutes
        ? forSize(tool.minutes, size) * MINUTE
        : tool.value
          ? Number(curse.values?.[tool.value] ?? 0) * 1000
          : 0;
    return (
        <Clock
            curse={curse}
            target={target}
            label={tool.label}
            hiding={hiding}
        />
    );
};

/** Something new every few minutes for as long as the curse lasts. */
const EveryTool = ({ curse, tool }: Props<"every">) => {
    useStore(second);
    const now = gameNow();
    const step = tool.minutes * MINUTE;
    const ran = Math.max(0, now - curse.at - paused(curse.at));
    const turn = Math.floor(ran / step) + 1;
    useEffect(() => {
        if (turn > 1) navigator.vibrate?.([200, 100, 200]);
    }, [turn]);
    return (
        <p className="text-[13px] text-muted-foreground">
            {tool.label}, now number {turn}
            <span role="timer" className={cn("block text-foreground", big)}>
                {formatClock(step - (ran % step))}
            </span>
        </p>
    );
};

/* Counting */

const CountTool = ({ curse, hiding, tool }: Props<"count">) => {
    const count = num(curse, "count");
    const target =
        tool.to ?? (tool.value ? Number(curse.values?.[tool.value] ?? 0) : 0);
    const steps = target >= 200 ? [100] : target >= 20 ? [1, 10] : [1];
    const add = (n: number) =>
        setTools(curse.id, { count: Math.max(0, count + n) });
    return (
        <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 text-[13px] text-muted-foreground">
                {tool.label}
                <span className={cn("block text-foreground", big)}>
                    {count}
                    {target > 0 && (
                        <span className="ml-1 text-[15px] font-semibold">
                            {count >= target ? "Reached" : `of ${target}`}
                        </span>
                    )}
                </span>
            </p>
            {!hiding && (
                <>
                    <button
                        type="button"
                        className={actionClass}
                        aria-label={`${steps[0]} less`}
                        disabled={count === 0}
                        onClick={() => add(-steps[0])}
                    >
                        <Minus aria-hidden className="size-5" />
                    </button>
                    {steps.map((step) => (
                        <button
                            key={step}
                            type="button"
                            className={primaryClass}
                            aria-label={`${step} more`}
                            onClick={() => add(step)}
                        >
                            {step === 1 ? (
                                <Plus aria-hidden className="size-5" />
                            ) : (
                                `+${step}`
                            )}
                        </button>
                    ))}
                </>
            )}
        </div>
    );
};

/** Until when they wait after the last miss; 0 when they can try. */
const useWait = (curse: Curse, minutes: [number, number, number]) => {
    const now = useStore(second) || gameNow();
    const size = useStore(sizeNow);
    const missed = num(curse, "missedAt");
    const until = missed
        ? after(missed, forSize(minutes, size) * MINUTE, pausesNow())
        : 0;
    const waiting = until > now;
    return {
        waiting,
        text: !waiting
            ? "Try now"
            : Number.isFinite(until)
              ? `Wait ${formatClock(until - now)}`
              : "Paused",
    };
};

/** A try which went wrong: the next one only after a while. */
const RetryTool = ({ curse, hiding, tool }: Props<"retry">) => {
    const { waiting, text } = useWait(curse, tool.minutes);
    const count = num(curse, "count");
    return (
        <div className="flex items-center gap-2">
            <p
                role="status"
                className="min-w-0 flex-1 text-[13px] text-muted-foreground"
            >
                {tool.label}: {count}
                <span className={cn("block text-foreground", big)}>{text}</span>
            </p>
            {!hiding && (
                <button
                    type="button"
                    className={cn(actionClass, "shrink-0")}
                    disabled={waiting}
                    onClick={() =>
                        setTools(curse.id, {
                            count: count + 1,
                            missedAt: Math.round(gameNow()),
                        })
                    }
                >
                    {tool.miss}
                </button>
            )}
        </div>
    );
};

/** Mind Meld: a word each, and after a miss a wait. No word twice. */
const MeldTool = ({ curse, hiding, tool }: Props<"meld">) => {
    const { waiting, text } = useWait(curse, tool.minutes);
    const [words, setWords] = useState(["", ""]);
    const count = num(curse, "count");
    const said = String(curse.tools?.said ?? "")
        .split(" · ")
        .filter(Boolean);
    const typed = words.map((w) => w.trim()).filter(Boolean);
    const twice = typed.find((w) =>
        said.some((s) => s.toLowerCase() === w.toLowerCase()),
    );
    const miss = () => {
        setTools(curse.id, {
            count: count + 1,
            missedAt: Math.round(gameNow()),
            said: [...said, ...typed].join(" · ").slice(-600),
        });
        setWords(["", ""]);
    };
    return (
        <div className="flex flex-col gap-2">
            <p role="status" className="text-[13px] text-muted-foreground">
                Round {count + 1}
                <span className={cn("block text-foreground", big)}>
                    {waiting ? text : "Count to three"}
                </span>
            </p>
            {said.length > 0 && (
                <p className="break-words text-[15px]">
                    Said already: {said.join(", ")}
                </p>
            )}
            {!hiding && (
                <>
                    <div className="flex gap-2">
                        {words.map((word, i) => (
                            <input
                                key={i}
                                className={cn(inputClass, "flex-1")}
                                aria-label={`Word ${i + 1}, if you want to note it`}
                                placeholder={`Word ${i + 1}`}
                                maxLength={30}
                                value={word}
                                onChange={(e) =>
                                    setWords(
                                        words.map((w, j) =>
                                            j === i ? e.target.value : w,
                                        ),
                                    )
                                }
                            />
                        ))}
                    </div>
                    {twice && (
                        <p role="alert" className="text-[15px] font-semibold">
                            {twice} was said before. It does not count.
                        </p>
                    )}
                    <div className="flex items-center gap-2 [&>button]:flex-1">
                        <span className="text-[15px] font-semibold">
                            Same word?
                        </span>
                        <button
                            type="button"
                            className={actionClass}
                            disabled={waiting}
                            onClick={miss}
                        >
                            No
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            disabled={waiting || !!twice || !!curse.doneAt}
                            onClick={() =>
                                hidesAlone.get()
                                    ? lift(curse.id)
                                    : markDone(curse.id)
                            }
                        >
                            Yes
                        </button>
                    </div>
                </>
            )}
        </div>
    );
};

const ListTool = ({ curse, hiding, tool }: Props<"list">) => (
    <div className="flex flex-wrap gap-x-4">
        {tool.items.map((item, i) => (
            <label key={item} className={checkClass}>
                <input
                    type="checkbox"
                    className={boxClass}
                    // Those of Empty Mind are the hiders' to tick
                    disabled={
                        !!room.get() && hiding !== (curse.card === "empty-mind")
                    }
                    checked={num(curse, `c${i}`) === 1}
                    onChange={(e) =>
                        setTools(curse.id, {
                            [`c${i}`]: e.target.checked ? 1 : 0,
                        })
                    }
                />
                {item}
            </label>
        ))}
    </div>
);

const WordTool = ({ curse, hiding }: Props<"word">) => (
    <label className="flex items-center gap-2 text-[15px]">
        Next category
        <select
            className={cn(inputClass, "min-w-0 flex-1")}
            disabled={hiding}
            value={num(curse, "word")}
            onChange={(e) =>
                setTools(curse.id, { word: Number(e.target.value) })
            }
        >
            {WORDS.map((word, i) => (
                <option key={word} value={i}>
                    {word}, {word.length} letters
                </option>
            ))}
        </select>
    </label>
);

/** What the seekers have to tell the hiders again and again. */
const ReportTool = ({ curse, hiding, tool }: Props<"report">) => {
    const [text, setText] = useState("");
    const { report, reportAt } = curse.tools ?? {};
    return (
        <div className="flex flex-col gap-2">
            {report ? (
                <p className="break-words text-[17px] font-semibold">
                    {report}
                    <span className="block text-[13px] font-normal text-muted-foreground">
                        Told at {clockTime(Number(reportAt))}
                    </span>
                </p>
            ) : (
                hiding && <Note>Nothing told yet</Note>
            )}
            {!hiding && (
                <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!text.trim()) return;
                        setTools(curse.id, {
                            report: text.trim(),
                            reportAt: Math.round(gameNow()),
                        });
                        setText("");
                    }}
                >
                    <input
                        className={cn(inputClass, "flex-1")}
                        aria-label={tool.label}
                        placeholder={tool.label}
                        maxLength={120}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                    />
                    <button
                        type="submit"
                        className={primaryClass}
                        disabled={!text.trim()}
                    >
                        Tell
                    </button>
                </form>
            )}
        </div>
    );
};

/* Hangman */

const HangmanTool = ({ curse, hiding }: Props<"hangman">) => {
    const now = useStore(second) || gameNow();
    const mine = useStore(secrets)[curse.id];
    const alone = useStore(hidesAlone);
    const [text, setText] = useState("");
    const { mask = "", letters = "", last = "" } = curse.tools ?? {};
    const tried = String(letters);
    const wait = hangmanWait(curse);
    const waiting = wait > now;
    const wrong = num(curse, "wrong");
    // Replied to by the phone with the word
    const open =
        tried !== String(curse.tools?.seen ?? "") || !!curse.tools?.guess;
    const typed = plainWord(text);
    const lost = last ? `Lost. The word was ${last}. ` : "";

    if (!mask) {
        return (
            <>
                {(waiting || lost) && (
                    <p role="status" className="text-[17px] font-bold">
                        {lost}
                        {waiting && `Wait ${formatClock(wait - now)}`}
                    </p>
                )}
                {hiding && curse.until === null ? (
                    <form
                        className="flex gap-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            if (setWord(curse.id, text)) setText("");
                        }}
                    >
                        <input
                            className={cn(inputClass, "flex-1")}
                            aria-label="Word of 5 letters, stays on this phone"
                            placeholder="Word of 5 letters"
                            autoComplete="off"
                            maxLength={8}
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                        />
                        <button
                            type="submit"
                            className={primaryClass}
                            disabled={typed.length !== WORD_LENGTH}
                        >
                            Use it
                        </button>
                    </form>
                ) : (
                    curse.until === null &&
                    !hiding && <Note>The hiders choose a word.</Note>
                )}
            </>
        );
    }
    return (
        <div className="flex flex-col gap-2">
            <p
                aria-label={`Word so far: ${String(mask).replace(/_/g, "blank ")}`}
                className="text-center font-mono text-3xl font-bold tracking-[0.3em]"
            >
                {String(mask)}
            </p>
            <p role="status" className="text-[15px] tabular-nums">
                {waiting
                    ? `Wait ${formatClock(wait - now)}`
                    : `${wrong} of ${MAX_WRONG} wrong`}
                {tried && `. Tried: ${[...tried].join(" ")}`}
                {open && ". Waiting for the hiders"}
            </p>
            {hiding && (
                <Note>
                    {mine
                        ? `Your word: ${mine}. ${alone ? "Enter what the seekers try." : "This phone replies while the app is open."}`
                        : "The phone with the word replies."}
                </Note>
            )}
            {(!hiding || alone) && (
                <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (typed.length === 1) {
                            if (!tried.includes(typed)) {
                                setTools(curse.id, { letters: tried + typed });
                            }
                        } else setTools(curse.id, { guess: typed });
                        setText("");
                    }}
                >
                    <input
                        className={cn(inputClass, "flex-1")}
                        aria-label="A letter or the whole word"
                        placeholder="Letter or word"
                        autoComplete="off"
                        maxLength={8}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                    />
                    <button
                        type="submit"
                        className={primaryClass}
                        disabled={
                            waiting ||
                            open ||
                            (typed.length !== 1 && typed.length !== WORD_LENGTH)
                        }
                    >
                        Try
                    </button>
                </form>
            )}
        </div>
    );
};

const PARTS: { [T in Tool["type"]]: (props: Props<T>) => React.ReactNode } = {
    dice: DiceTool,
    coin: CoinTool,
    watch: WatchTool,
    every: EveryTool,
    count: CountTool,
    retry: RetryTool,
    meld: MeldTool,
    list: ListTool,
    word: WordTool,
    report: ReportTool,
    hangman: HangmanTool,
};

/** Those which stay the hiders' own, also without a room. */
const HIDERS = new Set<Tool["type"]>(["list", "hangman"]);

export const CurseTools = ({
    curse,
    hiding: hides,
}: {
    curse: Curse;
    hiding: boolean;
}) => {
    // Without a room the hider notes for the seekers what they do
    const alone = useStore(hidesAlone);
    return (specOf(curse.card).tools ?? []).map((tool) => {
        const own = HIDERS.has(tool.type);
        const hiding = hides && (!alone || own);
        const Part = PARTS[tool.type] as (
            props: Props<Tool["type"]>,
        ) => React.ReactNode;
        return (
            <Part key={tool.type} curse={curse} hiding={hiding} tool={tool} />
        );
    });
};
