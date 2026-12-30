/**
 * Shows a Randomize on every phone: the same reel with the same result. The
 * draw is saved first, so skipping or closing changes nothing.
 */
import { persistentAtom } from "@nanostores/persistent";
import { useStore } from "@nanostores/react";
import { Camera, Check, CircleSlash, Dices } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useEdition } from "@/components/cards/shared";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { PlaceIcon } from "@/components/PlaceIcon";
import { Sheet } from "@/components/share/parts";
import { TypeIcon } from "@/components/TypeIcon";
import { showQuestion } from "@/lib/appearance";
import { questions } from "@/lib/context";
import { type Draw, type DrawOption, draws, makeDraw } from "@/lib/game/draw";
import { DRAW_MS, reelRows } from "@/lib/game/drawPick";
import { asks, gameNow, hidesAlone, replies } from "@/lib/game/ledger";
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

/** How long the result stays after the reel has stopped. */
const STAY_MS = 2000;

/** A phone which opens the app this long after a draw only shows the result. */
const REPLAY_MS = 30_000;

/** What was drawn, for both sides, in the card of the randomized question. */
export const DrawnLine = ({ askKey }: { askKey: number }) => {
    const draw = useStore(draws).get(askKey);
    const hiding = useStore(hider).enabled;
    const alone = useStore(hidesAlone);
    const made = useStore(questions).find((q) => q.key === draw?.key);
    if (!draw) return null;
    const waits =
        draw.todo &&
        !(made?.data as { submittedAt?: number } | undefined)?.submittedAt;
    return (
        <p className="text-[13px]">
            <span className="font-semibold">
                Drawn: {draw.options[draw.index].label}
            </span>
            {waits &&
                (alone
                    ? ". Tell the seekers"
                    : hiding
                      ? ". Waiting for the seekers"
                      : `. ${draw.todo}`)}
        </p>
    );
};

/** Seekers, after a randomize: the button, and then what was drawn. */
export const RandomDraw = ({ askKey }: { askKey: number }) => {
    const edition = useEdition();
    const drawn = useStore(draws).has(askKey);
    if (drawn) return <DrawnLine askKey={askKey} />;
    const draw = () => {
        const made = makeDraw(askKey, edition);
        if (made === "kept") {
            noticeToast(CircleSlash, "No other one left", {
                sentence:
                    "No other question of this kind is left. The hiders answer the first one.",
                detail: "Hiders answer the first one",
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
        <button type="button" className={primaryClass} onClick={draw}>
            <Dices aria-hidden className="size-5" />
            Draw a random question
        </button>
    );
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
                {alone && <p className="text-[13px]">The last one left.</p>}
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
                {done && (draw.todo || single) && (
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
