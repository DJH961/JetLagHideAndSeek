/** For seekers: what keeps them from asking, and which questions wait. */
import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import { BUTTON } from "@/components/cards/shared";
import { noticeToast } from "@/components/game/NoticeToast";
import { ArrowDown, ArrowUp, Clock, ListOrdered, X } from "@/components/icons";
import { questions } from "@/lib/context";
import { queuedText, reasonText, stateOf, useAsked } from "@/lib/game/catalog";
import {
    blockedNow,
    gameClock,
    gameNow,
    hold,
    movedBack,
    moveWaiting,
    queueWaitsUntil,
    second,
    unqueue,
    waiting,
} from "@/lib/game/ledger";
import { formatClock } from "@/lib/game/model";
import { subjectOf } from "@/lib/game/rules";
import { numbers } from "@/lib/numbering";
import { players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { questionTitle } from "@/lib/share/send";

import { objectToBlock } from "./AskSheet";
import { movedText } from "./waitingText";

const ICON = `${BUTTON} w-10 shrink-0 px-0 disabled:opacity-40`;

// Says on each seeker's phone why a question went back to the list
movedBack.listen((moved) => {
    if (!moved) return;
    const state = room.get()?.state;
    const entry = waiting.get().find((w) => w.key === moved.key);
    const sender = (
        state?.records[`q:${moved.first}`] ??
        state?.records[`q:ask-${moved.first}`]
    )?.clientId;
    const first = players.get().find((p) => p.clientId === sender)?.name;
    noticeToast(ListOrdered, movedText(first, entry?.by, room.get()?.name), {
        toastId: `moved-${moved.key}`,
    });
});

export const QueueNotice = () => {
    const now = useStore(second) || gameNow();
    const list = useStore(waiting);
    const $questions = useStore(questions);
    const $numbers = useStore(numbers);
    const inRoom = !!useStore(room);
    const game = useAsked();
    const [open, setOpen] = useState(false);
    useStore(gameClock);
    useStore(hold);
    const head = list[0];
    const blocked = blockedNow(now, head?.key);

    const titled = list.map((entry) => {
        const question = $questions.find((q) => q.key === entry.key);
        return {
            ...entry,
            title:
                entry.photo?.label ??
                (question ? questionTitle(question) : "Question"),
            vetoed: stateOf(
                entry.photo?.subject ?? (question ? subjectOf(question) : ""),
                game,
            ).blocked,
        };
    });

    // A question vetoed while another one waited must not go out
    const vetoed = titled.filter((x) => x.vetoed).map((x) => x.key);
    useEffect(() => {
        vetoed.forEach((key) => unqueue(key));
    }, [vetoed.join()]);

    const next = titled[0];
    if (!next && (!blocked || blocked.why === "waiting")) return null;
    const held = blocked ? null : queueWaitsUntil(now);
    const number =
        blocked?.why === "waiting" ? ($numbers.get(blocked.key) ?? 0) : 0;
    const when =
        next &&
        (held === null
            ? queuedText(blocked, now, number).toLowerCase()
            : `goes out in ${formatClock(held - now)}`);
    const many = list.length > 1;

    return (
        <div className="border-b border-border px-3 py-1 text-[13px]">
            <div className="flex items-center gap-2">
                <Clock aria-hidden className="size-4 shrink-0" />
                <p className="min-w-0 flex-1 break-words tabular-nums">
                    {/* The line below gives the same time */}
                    {blocked &&
                        !(blocked.why === "hiding" && next && !open) && (
                            <span>{reasonText(blocked, now, number)}</span>
                        )}
                    {next && !(open && many) && (
                        <span className="block font-semibold">
                            {next.title}: {when}
                        </span>
                    )}
                </p>
                {blocked && head && blocked.why !== "found" && (
                    <button
                        type="button"
                        className={BUTTON}
                        onClick={() => objectToBlock(head)}
                    >
                        Problem?
                    </button>
                )}
                {many ? (
                    <button
                        type="button"
                        aria-expanded={open}
                        className={BUTTON}
                        onClick={() => setOpen(!open)}
                    >
                        {list.length} waiting
                    </button>
                ) : (
                    next && (
                        <button
                            type="button"
                            className={BUTTON}
                            onClick={() => unqueue(next.key)}
                        >
                            Do not ask
                        </button>
                    )
                )}
            </div>
            {open && many && (
                <ol aria-label="Waiting questions" className="mt-1">
                    {titled.map((entry, i) => (
                        <li
                            key={entry.key}
                            className="flex items-center gap-1 py-0.5"
                        >
                            <p className="min-w-0 flex-1 break-words leading-tight">
                                <span className="block font-semibold">
                                    {i + 1}. {entry.title}
                                </span>
                                <span className="text-muted-foreground tabular-nums">
                                    {[inRoom && entry.by, i === 0 && when]
                                        .filter(Boolean)
                                        .join(" · ")}
                                </span>
                            </p>
                            <button
                                type="button"
                                aria-label={`Move ${entry.title} up`}
                                disabled={i === 0}
                                className={ICON}
                                onClick={() => moveWaiting(entry.key, -1)}
                            >
                                <ArrowUp aria-hidden className="size-4" />
                            </button>
                            <button
                                type="button"
                                aria-label={`Move ${entry.title} down`}
                                disabled={i === list.length - 1}
                                className={ICON}
                                onClick={() => moveWaiting(entry.key, 1)}
                            >
                                <ArrowDown aria-hidden className="size-4" />
                            </button>
                            <button
                                type="button"
                                aria-label={`Do not ask ${entry.title}`}
                                className={ICON}
                                onClick={() => unqueue(entry.key)}
                            >
                                <X aria-hidden className="size-4" />
                            </button>
                        </li>
                    ))}
                </ol>
            )}
        </div>
    );
};
