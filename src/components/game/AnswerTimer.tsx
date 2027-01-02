/** The open question on top: for a hider by when to answer, or the wait. */
import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import { panelSize, showQuestion } from "@/lib/appearance";
import { askSign } from "@/lib/askSign";
import { asks, gameClock, gameNow, replies, second } from "@/lib/game/ledger";
import {
    answerLeft,
    answerSpent,
    type Ask,
    formatClock,
    isBeforeRound,
    isPaused,
    isRevealed,
    isUntimed,
    type Outcome,
} from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { numbers } from "@/lib/numbering";
import { sendings } from "@/lib/share/handshake";
import { room } from "@/lib/share/roomSession";
import { RANK, topFresh, topOpen } from "@/lib/topItems";

import { AskPlate } from "./Plates";
import { Top } from "./Top";

const sentence = (text: string) => text[0].toUpperCase() + text.slice(1);

/** The deadline of a question as button text: when it is, and how soon. */
export const DeadlineLabel = ({
    deadline,
    now,
}: {
    deadline: number;
    now: number;
}) => (
    <span className="flex flex-col leading-tight">
        <span>Send at deadline</span>
        <span className="text-[13px] font-normal tabular-nums">
            {new Date(deadline).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
            })}
            , in {formatClock(deadline - now)}
        </span>
    </span>
);

const openAsk = (ask: Ask) => {
    panelSize.set("half");
    showQuestion(ask.key, "questions");
};

/** What waits for this hider, and answers the seekers do not see yet. */
export const useOpenAnswers = () => {
    const hiding = useStore(hider).enabled;
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const list = useStore(asks);
    const all = useStore(replies);
    const $numbers = useStore(numbers);
    const now = useStore(second);
    if (!hiding || !(inRoom || clock) || !now) return [];

    const nameOf = (ask: Ask) =>
        `question ${$numbers.get(ask.key) || ""}`.trim();
    return list.flatMap((ask) => {
        if (!ask.at || isBeforeRound(ask, clock)) return [];
        const reply = all.find((r) => r.key === ask.key);
        if (reply) {
            const left = reply.revealAt - now;
            return left > 0
                ? [
                      {
                          ask,
                          late: false,
                          waits: true,
                          held: true,
                          free: undefined,
                          count: "",
                          end: formatClock(left),
                          number: $numbers.get(ask.key) || 0,
                          open: () => openAsk(ask),
                          title: "Answer scheduled",
                          detail: `${sentence(nameOf(ask))}, ${ask.label}`,
                      },
                  ]
                : [];
        }
        const left = answerLeft(ask, now, clock);
        const time =
            left === Infinity || (left > 0 && isPaused(clock, now))
                ? "Paused"
                : left < 0
                  ? `${formatClock(-left)} late`
                  : formatClock(left);
        // Alone it counts up, as nobody knows exactly when it was asked
        const spent = inRoom ? null : answerSpent(ask, now, clock);
        const free = isUntimed(ask)
            ? "Not answered yet"
            : time !== "Paused" && spent !== null
              ? `${formatClock(spent)} ago`
              : undefined;
        return [
            {
                ask,
                free,
                count: free && !isUntimed(ask) ? formatClock(spent!) : "Open",
                late: left < 0,
                waits: time === "Paused" && !isUntimed(ask),
                held: false,
                end: time,
                number: $numbers.get(ask.key) || 0,
                open: () => openAsk(ask),
                title: `Answer ${nameOf(ask)}`,
                detail: ask.label,
            },
        ];
    });
};

/**
 * For seekers: the question the hiders have not answered yet. The newest one,
 * as without a clock old ones can stay open.
 */
const useWaiting = () => {
    const hiding = useStore(hider).enabled;
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const list = useStore(asks);
    const all = useStore(replies);
    const $numbers = useStore(numbers);
    const now = useStore(second);
    if (hiding || !(inRoom || clock) || !now) return [];
    const ask = list.findLast(
        (x) =>
            x.at &&
            !isBeforeRound(x, clock) &&
            // One held back is not known here yet
            !isRevealed(
                all.find((r) => r.key === x.key),
                now,
            ),
    );
    if (!ask) return [];
    // No time runs before it is out
    const unsent = ask.start === Infinity;
    const free = isUntimed(ask);
    const left = answerLeft(ask, now, clock);
    const paused = left === Infinity || (left > 0 && isPaused(clock, now));
    const number = $numbers.get(ask.key);
    return [
        {
            ask,
            title: `Waiting for answer ${number || ""}`.trim(),
            detail: ask.label,
            short: unsent
                ? "Not sent"
                : free
                  ? "Open"
                  : paused
                    ? "Paused"
                    : left < 0
                      ? "Late"
                      : formatClock(left),
            sub: unsent
                ? "Not sent yet"
                : free
                  ? "Waiting"
                  : paused
                    ? "Waiting, paused"
                    : left < 0
                      ? `${formatClock(-left)} late`
                      : `Waiting, ${formatClock(left)}`,
        },
    ];
};

/** How long an answered question stays in the row. */
const DONE_MS = 1500;
const ENDS: Record<Outcome, string> = {
    answered: "Answered",
    veto: "Vetoed",
    randomize: "Randomized",
    cannot: "No answer",
};

/** Those of `open` which just got their answer, for a moment. */
const useJustDone = (open: Ask[]) => {
    const all = useStore(replies);
    const [before, setBefore] = useState(open);
    const [done, setDone] = useState<{ ask: Ask; end: string }[]>([]);
    const keys = (list: Ask[]) => list.map((x) => x.key).join();
    // While drawing, so that the plate stays instead of coming in again
    if (keys(before) !== keys(open)) {
        setBefore(open);
        const now = gameNow();
        const gone = before.flatMap((ask) => {
            const reply = all.find((r) => r.key === ask.key);
            return reply &&
                isRevealed(reply, now) &&
                !open.some((x) => x.key === ask.key)
                ? [{ ask, end: ENDS[reply.outcome] }]
                : [];
        });
        if (gone.length) setDone(gone);
    }
    useEffect(() => {
        if (!done.length) return;
        const timer = setTimeout(() => setDone([]), DONE_MS);
        return () => clearTimeout(timer);
    }, [done]);
    return done.filter(({ ask }) => !open.some((x) => x.key === ask.key));
};

/** In the list on top of the map: the plate as wide as the list. */
const AskLine = ({
    ask,
    title,
    detail,
    sub,
    scheduled,
}: {
    ask: Ask;
    title: string;
    detail: string;
    sub: string;
    scheduled?: boolean;
}) => {
    const { kind, Icon } = askSign(ask);
    const fresh = useStore(topFresh).includes(`answer-${ask.key}`);
    return (
        <button
            type="button"
            className="block w-full px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onClick={() => {
                topOpen.set(false);
                openAsk(ask);
            }}
        >
            <AskPlate
                kind={kind}
                of={ask.key}
                Icon={Icon}
                name={
                    <>
                        <span className="break-words font-show text-[14px] leading-tight">
                            {title}
                            {fresh && (
                                <span className="ml-1.5 inline-block rounded bg-[#14202b] px-1 text-[11px] leading-4 text-white">
                                    New
                                </span>
                            )}
                        </span>
                        <span className="break-words text-[13px] leading-tight">
                            {ask.type === "photo" && (
                                <span className="sr-only">
                                    Photo question.{" "}
                                </span>
                            )}
                            {detail}
                        </span>
                    </>
                }
                sub={
                    <span role="timer">
                        {scheduled
                            ? `The seekers see it in ${sub.split(", ")[1]}`
                            : sub}
                    </span>
                }
                scheduled={scheduled}
                className="min-h-14"
                tile="w-14 [&>svg]:size-8"
            />
        </button>
    );
};

/** The open question, in the row and in the list on top of the map. */
export const AnswerTimer = () => {
    const hiding = useStore(hider).enabled;
    const over = useStore(gameClock)?.foundAt != null;
    const answers = useOpenAnswers();
    const waiting = useWaiting();
    const done = useJustDone([...answers, ...waiting].map((x) => x.ask));
    // The questions still show it, but nothing presses any more
    if (over) return null;
    const shown = [
        ...answers.map(
            ({ ask, late, held, waits, title, detail, end, free, count }) => ({
                ask,
                title,
                detail,
                rank: held ? RANK.scheduled : RANK.answer,
                // Nothing can be sent during a pause
                tone: late
                    ? ("warn" as const)
                    : waits
                      ? undefined
                      : ("ask" as const),
                about: late ? ["late"] : undefined,
                end: free ? count : late ? "Late" : end,
                sub: held
                    ? // Sent at once: nothing to count down
                      end === "0:00"
                        ? "Sending"
                        : `Scheduled, ${end}`
                    : free
                      ? free
                      : late
                        ? end
                        : waits
                          ? "Answer, paused"
                          : `Answer in ${end}`,
                done: false,
                scheduled: held && end !== "0:00",
                // Whoever scheduled it knows
                mine: held,
            }),
        ),
        ...waiting.map(({ ask, title, detail, short, sub }) => ({
            ask,
            title,
            detail,
            rank: RANK.waiting,
            tone: undefined,
            about: undefined,
            mine: `ask-${ask.key}` in sendings.get(),
            end: short,
            sub,
            done: false,
        })),
        ...done.map(({ ask, end }) => ({
            ask,
            title: end,
            detail: ask.label,
            rank: hiding ? RANK.answer : RANK.waiting,
            tone: undefined,
            about: undefined,
            end: undefined,
            sub: end,
            done: true,
        })),
    ];
    return shown.map(({ ask, title, detail, ...item }) => {
        const { kind, Icon, name } = askSign(ask);
        return (
            <div key={ask.key}>
                <Top
                    id={`answer-${ask.key}`}
                    {...item}
                    kind={kind}
                    of={ask.key}
                    Icon={Icon}
                    text={name}
                    say={`${title}: ${detail}`}
                    onTap={() => openAsk(ask)}
                />
                <AskLine
                    ask={ask}
                    title={title}
                    detail={detail}
                    sub={item.sub}
                    scheduled={"scheduled" in item && item.scheduled}
                />
            </div>
        );
    });
};
