/** On the map of a hider: what is still to be answered, and by when. */
import { useStore } from "@nanostores/react";
import { Camera, Hourglass, MessageCircleQuestion } from "lucide-react";

import { panelSize, showQuestion } from "@/lib/appearance";
import { asks, gameClock, replies, second } from "@/lib/game/ledger";
import {
    type Ask,
    deadlineOf,
    formatClock,
    isBeforeRound,
    isPaused,
    timeLeft,
} from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { numbers } from "@/lib/numbering";
import { room } from "@/lib/share/roomSession";
import { RANK, topOpen } from "@/lib/topItems";
import { cn } from "@/lib/utils";

import { Line } from "./Line";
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

export const AnswerTimer = ({
    top = false,
}: {
    /** In the list on top, not in the panel. */
    top?: boolean;
}) => {
    const hiding = useStore(hider).enabled;
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const list = useStore(asks);
    const all = useStore(replies);
    const $numbers = useStore(numbers);
    const now = useStore(second);
    if (!hiding || !(inRoom || clock) || !now) return null;
    // The questions still show it, but nothing presses any more
    if (top && clock?.foundAt != null) return null;

    const nameOf = (ask: Ask) =>
        `question ${$numbers.get(ask.key) || ""}`.trim();
    const open = (ask: Ask) => {
        panelSize.set("half");
        showQuestion(ask.key, "questions");
    };

    const shown = list.flatMap((ask) => {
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
                          short: "Sent, seen in",
                          end: formatClock(left),
                          title: "Answer sent",
                          detail: `${sentence(nameOf(ask))}. Seekers see it in`,
                      },
                  ]
                : [];
        }
        const left = timeLeft(deadlineOf(ask, clock), now, clock);
        const time =
            left === Infinity || (left > 0 && isPaused(clock, now))
                ? "Paused"
                : left < 0
                  ? `${formatClock(-left)} late`
                  : formatClock(left);
        return [
            {
                ask,
                late: left < 0,
                waits: time === "Paused",
                held: false,
                short: `Answer ${$numbers.get(ask.key) || ""}`.trim(),
                end: time,
                title: `Answer ${nameOf(ask)}`,
                detail: ask.label,
            },
        ];
    });

    return shown.map(
        ({ ask, late, held, waits, title, detail, short, end }) => {
            const Icon = held
                ? Hourglass
                : ask.type === "photo"
                  ? Camera
                  : MessageCircleQuestion;
            // Nothing can be sent during a pause
            const tone = late ? "warn" : waits ? undefined : "ask";
            const line = (
                <Line
                    id={`answer-${ask.key}`}
                    Icon={Icon}
                    tone={tone}
                    title={title}
                    detail={
                        <>
                            {ask.type === "photo" && (
                                <span className="sr-only">
                                    Photo question.{" "}
                                </span>
                            )}
                            {detail}
                        </>
                    }
                    end={<span role="timer">{end}</span>}
                    onTap={() => {
                        topOpen.set(false);
                        open(ask);
                    }}
                />
            );
            return top ? (
                <div key={ask.key}>
                    <Top
                        id={`answer-${ask.key}`}
                        rank={held ? RANK.sent : RANK.answer}
                        Icon={Icon}
                        text={short}
                        end={end}
                        tone={tone}
                        about={late ? ["late"] : undefined}
                        onTap={() => open(ask)}
                    />
                    {line}
                </div>
            ) : (
                <div
                    key={ask.key}
                    className={cn(
                        "rounded-xl border bg-card text-card-foreground",
                        held
                            ? "border-border"
                            : late
                              ? "border-destructive"
                              : "border-primary",
                    )}
                >
                    {line}
                </div>
            );
        },
    );
};
