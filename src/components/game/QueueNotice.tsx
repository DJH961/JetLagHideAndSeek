/** For seekers: what keeps them from asking, and which question waits. */
import { useStore } from "@nanostores/react";
import { Clock } from "lucide-react";
import { useEffect } from "react";

import { BUTTON } from "@/components/cards/shared";
import { questions } from "@/lib/context";
import { queuedText, stateOf, useAsked } from "@/lib/game/catalog";
import {
    blockedNow,
    gameClock,
    gameNow,
    hold,
    queue,
    second,
    unqueue,
} from "@/lib/game/ledger";
import { type Blocked, formatClock } from "@/lib/game/model";
import { subjectOf } from "@/lib/game/rules";
import { questionNumber } from "@/lib/questionStyle";
import { questionTitle } from "@/lib/share/send";

const reason = (blocked: Blocked, now: number, number: number) => {
    switch (blocked.why) {
        case "hiding":
            return `Hiding time, ${formatClock(blocked.until - now)} left`;
        case "hold":
            return blocked.until === null
                ? `Curse: ${blocked.label}, until lifted`
                : `Curse: ${blocked.label}, ${formatClock(blocked.until - now)} left`;
        case "paused":
            return "Game paused";
        case "found":
            return "The round is over";
        case "waiting":
            return number
                ? `Waiting for question ${number}`
                : "Waiting for the photo";
    }
};

export const QueueNotice = () => {
    const now = useStore(second) || gameNow();
    const waiting = useStore(queue);
    const $questions = useStore(questions);
    const game = useAsked();
    useStore(gameClock);
    useStore(hold);
    const blocked = blockedNow(now);
    const question = $questions.find((q) => q.key === waiting?.key);
    const vetoed =
        !!waiting &&
        stateOf(
            waiting.photo?.subject ?? (question ? subjectOf(question) : ""),
            game,
        ).blocked;

    // A question vetoed while another one waited must not go out
    useEffect(() => {
        if (vetoed) unqueue();
    }, [vetoed]);

    const next =
        waiting?.photo?.label ?? (question ? questionTitle(question) : null);
    if (!next && (!blocked || blocked.why === "waiting")) return null;
    const number =
        blocked?.why === "waiting"
            ? questionNumber($questions, blocked.key)
            : 0;

    return (
        <div className="flex items-center gap-2 border-b border-border px-3 py-1 text-[13px]">
            <Clock aria-hidden className="size-4 shrink-0" />
            <p className="min-w-0 flex-1 break-words tabular-nums">
                {blocked && <span>{reason(blocked, now, number)}</span>}
                {next && (
                    <span className="block font-semibold">
                        {next}: {queuedText(blocked, now, number).toLowerCase()}
                    </span>
                )}
            </p>
            {next && (
                <button type="button" className={BUTTON} onClick={unqueue}>
                    Do not ask
                </button>
            )}
        </div>
    );
};
