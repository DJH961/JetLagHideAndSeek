/**
 * Shows a Randomize on every phone: the same reel with the same result. The
 * draw is saved first, so skipping or closing changes nothing.
 */
import { persistentAtom } from "@nanostores/persistent";
import { useStore } from "@nanostores/react";
import { computed } from "nanostores";
import { useEffect, useRef, useState } from "react";

import { useEdition } from "@/components/cards/shared";
import { actionClass, primaryClass } from "@/components/hider/styles";
import {
    Camera,
    Check,
    CircleSlash,
    Dices,
    ListChecks,
    Pencil,
} from "@/components/icons";
import { PlaceIcon } from "@/components/PlaceIcon";
import { Sheet } from "@/components/share/parts";
import { Pair } from "@/components/tabs/parts";
import { TypeIcon } from "@/components/TypeIcon";
import { showQuestion } from "@/lib/appearance";
import { questions } from "@/lib/context";
import {
    type Draw,
    drawFixLeft,
    type DrawOption,
    draws,
    makeDraw,
    poolFor,
} from "@/lib/game/draw";
import { DRAW_MS, reelRows } from "@/lib/game/drawPick";
import {
    asks,
    gameNow,
    hidesAlone,
    records,
    replies,
    second,
} from "@/lib/game/ledger";
import { hider } from "@/lib/hider";
import { QUESTION_LABELS } from "@/lib/questionStyle";
import { cn } from "@/lib/utils";
import type { Question } from "@/maps/schema";

import { noticeToast } from "./NoticeToast";

/** Draws whose reel this phone has shown to the end. */
const seen = persistentAtom<string[]>("drawsSeen", [], {
    encode: JSON.stringify,
    decode: JSON.parse,
});
const idOf = (draw: Draw) => `${draw.from}@${draw.reply}@${draw.key}`;
/** Whether the reel has told what was drawn, for the banner after it. */
export const drawSeen = computed(
    seen,
    (list) => (draw: Draw) => list.includes(idOf(draw)),
);

/** How long the result stays after the reel has stopped. */
const STAY_MS = 2000;

/** A phone which opens the app this long after a draw only shows the result. */
const REPLAY_MS = 30_000;

/** Seconds in which the draw can still be corrected; 0 once it is too late. */
const useFixLeft = (askKey: number) => {
    useStore(draws);
    useStore(replies);
    useStore(records);
    const now = useStore(second) || gameNow();
    return Math.ceil(drawFixLeft(askKey, now) / 1000);
};

/** What was drawn, for both sides, in the card of the randomized question. */
const DrawnLine = ({ askKey, draw }: { askKey: number; draw: Draw }) => {
    const hiding = useStore(hider).enabled;
    const alone = useStore(hidesAlone);
    const made = useStore(questions).find((q) => q.key === draw.key);
    const left = useFixLeft(askKey);
    const [choosing, setChoosing] = useState(false);
    const waits =
        draw.todo &&
        !(made?.data as { submittedAt?: number } | undefined)?.submittedAt;
    return (
        <>
            <p className="break-words text-[13px]">
                <span className="font-semibold">
                    Drawn: {draw.options[draw.index].label}
                </span>
                {draw.name &&
                    `, ${draw.typed ? "entered " : ""}by ${draw.name}`}
                {waits &&
                    (alone
                        ? ". Tell the seekers"
                        : hiding
                          ? ". Waiting for the seekers"
                          : `. ${draw.todo}`)}
            </p>
            {left > 0 && (
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => setChoosing(true)}
                >
                    <Pencil aria-hidden className="size-4" />
                    <span className="tabular-nums">
                        Not this one? Change, {left} s
                    </span>
                </button>
            )}
            {choosing && (
                <ChooseDrawn
                    askKey={askKey}
                    onClose={() => setChoosing(false)}
                />
            )}
        </>
    );
};

/** For one drawn with cards, dice or by voice: which question it was. */
const ChooseDrawn = ({
    askKey,
    onClose,
}: {
    askKey: number;
    onClose: () => void;
}) => {
    const edition = useEdition();
    useStore(records);
    const now = useStore(draws).get(askKey);
    const [late, setLate] = useState(false);
    const list = poolFor(askKey, edition);
    const choose = (subject: string) => {
        const made = makeDraw(askKey, edition, subject);
        const taken =
            typeof made === "object" &&
            made.options[made.index].subject === subject;
        // The other side was faster, or it was asked meanwhile
        if (taken) onClose();
        else setLate(true);
    };
    return (
        <Sheet label="Which one was drawn?" onDismiss={onClose}>
            <h2 className="text-[17px] font-semibold">Which one was drawn?</h2>
            {late && (
                <p role="alert" className="text-[15px] font-semibold">
                    {now
                        ? `Already drawn: ${now.options[now.index].label}`
                        : "This one cannot be asked any more."}
                </p>
            )}
            <ul className="-mx-1 flex max-h-[55dvh] flex-col divide-y divide-border overflow-y-auto">
                {list.map((entry) => (
                    <li key={entry.subject}>
                        <button
                            type="button"
                            className="flex min-h-12 w-full items-center gap-3 px-2 py-1.5 text-left text-[15px] font-semibold leading-tight hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            onClick={() => choose(entry.subject)}
                        >
                            <OptionIcon option={entry} />
                            <span className="min-w-0 flex-1 break-words">
                                {entry.name}
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
            {!list.length && (
                <p className="text-[15px]">
                    No open question of this kind is left.
                </p>
            )}
            <button type="button" className={actionClass} onClick={onClose}>
                Cancel
            </button>
        </Sheet>
    );
};

/** After a randomize, for both sides: draws or enters, then what it was. */
export const RandomDraw = ({ askKey }: { askKey: number }) => {
    const edition = useEdition();
    const hiding = useStore(hider).enabled;
    const draw = useStore(draws).get(askKey);
    const nothing = useNothingLeft(askKey);
    const [choosing, setChoosing] = useState(false);
    if (draw) return <DrawnLine askKey={askKey} draw={draw} />;
    if (nothing) {
        return (
            <p className="text-[13px]">
                No open question of this kind is left.
            </p>
        );
    }
    const pick = () => {
        const made = makeDraw(askKey, edition);
        if (made === "kept") {
            const who = hiding ? "Answer" : "The hiders answer";
            noticeToast(CircleSlash, "No other one left", {
                sentence: `No other question of this kind is left. ${who} the first one.`,
                detail: `${who} the first one`,
            });
        }
        if (made === "none") {
            noticeToast(CircleSlash, "None left", {
                sentence: "No open question of this kind is left.",
                detail: "of this kind",
            });
        }
    };
    return (
        <div className="flex flex-col gap-2">
            <p className="text-[15px] font-semibold">Draw the new question</p>
            <Pair>
                <button type="button" className={primaryClass} onClick={pick}>
                    <Dices
                        aria-hidden
                        className="size-5 shrink-0 max-[359px]:hidden"
                    />
                    At random
                </button>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => setChoosing(true)}
                >
                    <ListChecks
                        aria-hidden
                        className="size-5 shrink-0 max-[359px]:hidden"
                    />
                    Enter yours
                </button>
            </Pair>
            {choosing && (
                <ChooseDrawn
                    askKey={askKey}
                    onClose={() => setChoosing(false)}
                />
            )}
        </div>
    );
};

/** Drawn already, but no question was there to take its place. */
const useNothingLeft = (askKey: number) => {
    const mark = useStore(records)[`q:drawdone-${askKey}`] as
        | { reply: number; key?: number }
        | undefined;
    const reply = useStore(replies).find((r) => r.key === askKey);
    return !!mark && mark.key === undefined && mark.reply === reply?.at;
};

const ROW = 48;

const OptionIcon = ({ option }: { option: DrawOption }) =>
    option.type === "photo" ? (
        <Camera aria-hidden className="size-6 shrink-0" />
    ) : option.value ? (
        <PlaceIcon value={option.value as any} className="size-6" />
    ) : (
        <TypeIcon type={option.type as Question["id"]} className="size-6" />
    );

const still = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const markSeen = (draw: Draw) => {
    if (seen.get().includes(idOf(draw))) return;
    seen.set([...seen.get(), idOf(draw)].slice(-50));
};

const DrawSheet = ({ draw }: { draw: Draw }) => {
    const { options, index } = draw;
    const alone = options.length === 1;
    const [done, setDone] = useState(
        () => alone || still() || gameNow() - draw.at > REPLAY_MS,
    );
    const [told, setTold] = useState("");
    const strip = useRef<HTMLDivElement>(null);
    const single = useStore(hidesAlone);
    // Without a room the hider sees to the drawn question too
    const hiding = useStore(hider).enabled && !single;
    const made = useStore(questions).some((q) => q.key === draw.key);
    const asked = useStore(asks).some((a) => a.key === draw.key);
    const drawn = options[index];
    const photo = drawn.type === "photo";
    const rows = alone ? [] : reelRows(options.length, index);
    const end = `translateY(${-(rows.length - 3) * ROW}px)`;
    const there = asked || (!hiding && made);
    const close = () => markSeen(draw);

    // The new question is live by now, so the reel gets out of the way
    useEffect(() => {
        if (!done) return;
        const timer = setTimeout(close, STAY_MS);
        return () => clearTimeout(timer);
    }, [done]);

    useEffect(() => {
        if (done) return;
        // Fast at first, then slower
        const run = strip.current?.animate?.(
            [{ transform: "translateY(0)" }, { transform: end }],
            { duration: DRAW_MS, easing: "cubic-bezier(0.15, 0.6, 0.2, 1)" },
        );
        const timer = setTimeout(() => setDone(true), DRAW_MS);
        return () => {
            clearTimeout(timer);
            run?.cancel();
        };
    }, [done]);

    // Said once, after the region is there
    useEffect(() => {
        if (done) setTold(`Drawn: ${drawn.label}`);
    }, [done]);

    const title = `Random ${photo ? "photo" : QUESTION_LABELS[drawn.type as Question["id"]].toLowerCase()} question`;

    return (
        <Sheet label={title} onDismiss={close}>
            <div className="flex flex-col gap-2" onClick={close}>
                <h2 className="text-[17px] font-semibold">{title}</h2>
                {draw.typed ? (
                    <p className="text-[13px]">
                        Entered by {draw.name ?? "you"}
                    </p>
                ) : (
                    alone && <p className="text-[13px]">The last one left.</p>
                )}
                <div
                    aria-hidden
                    className="relative overflow-hidden"
                    style={{ height: alone ? ROW : 3 * ROW }}
                >
                    <div
                        ref={strip}
                        style={{ transform: alone ? undefined : end }}
                    >
                        {(alone ? [0] : rows).map((option, i) => {
                            const hit = alone || i === rows.length - 2;
                            return (
                                <div
                                    key={i}
                                    className={cn(
                                        "flex items-center gap-2 px-3 text-[15px] leading-tight transition-opacity",
                                        done && !hit && "opacity-30",
                                        done && hit && "font-bold",
                                    )}
                                    style={{ height: ROW }}
                                >
                                    <OptionIcon option={options[option]} />
                                    <span className="line-clamp-2 min-w-0 flex-1 break-words">
                                        {options[option].name}
                                    </span>
                                    {done && hit && (
                                        <Check className="size-6 shrink-0" />
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    <div
                        className={cn(
                            "pointer-events-none absolute inset-x-0 rounded-md border-primary",
                            done ? "border-4" : "border-2",
                        )}
                        style={{ top: alone ? 0 : ROW, height: ROW }}
                    />
                </div>
                <p role="status" className="sr-only">
                    {told}
                </p>
                {done && (single ? !draw.typed : draw.todo) && (
                    <p className="text-[15px] font-semibold">
                        {single
                            ? "Tell the seekers what was drawn"
                            : hiding
                              ? "Waiting for the seekers"
                              : draw.todo}
                    </p>
                )}
                <div className="flex gap-2">
                    <button
                        type="button"
                        className={cn(actionClass, "min-w-0 flex-1")}
                        onClick={close}
                    >
                        Close
                    </button>
                    {done && there && (
                        <button
                            type="button"
                            className={cn(primaryClass, "min-w-0 flex-[2]")}
                            onClick={() => {
                                close();
                                showQuestion(draw.key, "questions");
                            }}
                        >
                            See question
                        </button>
                    )}
                </div>
            </div>
        </Sheet>
    );
};

/** The reel, once for every draw, on the phones of both sides. */
export const DrawShow = () => {
    const all = useStore(draws);
    const shown = useStore(seen);
    const waiting = [...all.values()]
        .filter((d) => !shown.includes(idOf(d)))
        .sort((a, b) => a.at - b.at);
    // A newer draw takes the place of the one on screen
    const next = waiting.pop();
    const older = waiting.map(idOf).join(" ");
    useEffect(() => {
        waiting.forEach(markSeen);
    }, [older]);
    // So does an answer to the drawn question
    const over = useStore(replies).some((r) => r.key === next?.key);
    useEffect(() => {
        if (next && over) markSeen(next);
    }, [over]);
    return next ? <DrawSheet key={idOf(next)} draw={next} /> : null;
};
