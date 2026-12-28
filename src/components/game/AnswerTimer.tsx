/** On the map of a hider: what is still to be answered, and by when. */
import { useStore } from "@nanostores/react";
import { Camera, Hourglass, Timer } from "lucide-react";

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
import { cn } from "@/lib/utils";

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

export const AnswerTimer = () => {
    const hiding = useStore(hider).enabled;
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const list = useStore(asks);
    const all = useStore(replies);
    const $numbers = useStore(numbers);
    const now = useStore(second);
    if (!hiding || !(inRoom || clock) || !now) return null;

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
                          held: true,
                          text: `Sent. Seekers see the ${nameOf(ask)} answer in ${formatClock(left)}`,
                      },
                  ]
                : [];
        }
        const left = timeLeft(deadlineOf(ask, clock), now, clock);
        const time =
            left === Infinity || (left > 0 && isPaused(clock, now))
                ? "paused"
                : left < 0
                  ? `${formatClock(-left)} late`
                  : `${formatClock(left)} left`;
        return [
            {
                ask,
                late: left < 0,
                held: false,
                text: `Answer ${nameOf(ask)}: ${time}`,
            },
        ];
    });

    return shown.map(({ ask, late, held, text }) => {
        const Icon = held ? Hourglass : Timer;
        return (
            <button
                key={ask.key}
                type="button"
                onClick={() => open(ask)}
                className={cn(
                    "pointer-events-auto flex min-h-11 max-w-[calc(100%-3.5rem)] items-center gap-2 self-start rounded-md border px-3 text-left tabular-nums shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    held
                        ? "border-border bg-card text-[13px] text-card-foreground"
                        : late
                          ? "border-destructive bg-destructive text-[17px] font-semibold text-destructive-foreground"
                          : "border-primary bg-primary text-[17px] font-semibold text-primary-foreground",
                )}
            >
                <Icon aria-hidden className="size-5 shrink-0" />
                {ask.type === "photo" && (
                    <>
                        <Camera aria-hidden className="size-5 shrink-0" />
                        <span className="sr-only">Photo question.</span>
                    </>
                )}
                <span role="timer">{text}</span>
            </button>
        );
    });
};
