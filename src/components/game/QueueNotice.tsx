/** For seekers: what keeps them from asking, and which question waits. */
import { useStore } from "@nanostores/react";
import { Clock } from "lucide-react";
import { useEffect } from "react";

import { BUTTON } from "@/components/cards/shared";
import { questions } from "@/lib/context";
import { queuedText, reasonText, stateOf, useAsked } from "@/lib/game/catalog";
import {
    blockedNow,
    gameClock,
    gameNow,
    hold,
    queue,
    second,
    unqueue,
} from "@/lib/game/ledger";
import { subjectOf } from "@/lib/game/rules";
import { numbers } from "@/lib/numbering";
import { questionTitle } from "@/lib/share/send";

import { objectToBlock } from "./AskSheet";

export const QueueNotice = () => {
    const now = useStore(second) || gameNow();
    const waiting = useStore(queue);
    const $questions = useStore(questions);
    const $numbers = useStore(numbers);
    const game = useAsked();
    useStore(gameClock);
    useStore(hold);
    const blocked = blockedNow(now, waiting?.key);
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
            ? ($numbers.get(blocked.key) ?? 0)
            : 0;

    return (
        <div className="flex items-center gap-2 border-b border-border px-3 py-1 text-[13px]">
            <Clock aria-hidden className="size-4 shrink-0" />
            <p className="min-w-0 flex-1 break-words tabular-nums">
                {blocked && <span>{reasonText(blocked, now, number)}</span>}
                {next && (
                    <span className="block font-semibold">
                        {next}: {queuedText(blocked, now, number).toLowerCase()}
                    </span>
                )}
            </p>
            {blocked && waiting && blocked.why !== "found" && (
                <button
                    type="button"
                    className={BUTTON}
                    onClick={() => objectToBlock(waiting)}
                >
                    Wrong?
                </button>
            )}
            {next && (
                <button type="button" className={BUTTON} onClick={unqueue}>
                    Do not ask
                </button>
            )}
        </div>
    );
};
