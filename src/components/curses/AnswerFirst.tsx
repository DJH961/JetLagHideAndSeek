/** An answer which came along with a curse, on top of the curse. */
import { useStore } from "@nanostores/react";

import { Disc } from "@/components/cards/Disc";
import { Pictures } from "@/components/photo/Pictures";
import { questions } from "@/lib/context";
import { asks, gameNow, replies, second } from "@/lib/game/ledger";
import { type Curse, isRevealed, type Reply } from "@/lib/game/model";
import { numbers } from "@/lib/numbering";
import { stageOf } from "@/lib/share/gameRoom";
import { answerText, questionTitle } from "@/lib/share/send";

/** So close together, the answer is news still. */
const TOGETHER_MS = 90_000;

const OUTCOMES = {
    answered: "Answered",
    veto: "Vetoed",
    randomize: "Randomized",
    cannot: "Cannot be answered",
};

/** The reply the seekers may not have seen yet, below this curse. */
export const answerWith = (
    curse: Pick<Curse, "at" | "after">,
    list: Reply[],
    now: number,
) => {
    const shown = list.filter((r) => isRevealed(r, now));
    return (
        shown.find((r) => r.key === curse.after) ??
        shown
            .filter((r) => r.revealAt >= curse.at - TOGETHER_MS)
            .sort((a, b) => b.revealAt - a.revealAt)[0]
    );
};

export const AnswerFirst = ({ curse }: { curse: Curse }) => {
    useStore(second);
    const list = useStore(questions);
    const reply = answerWith(curse, useStore(replies), gameNow());
    const ask = useStore(asks).find((a) => a.key === reply?.key);
    const $numbers = useStore(numbers);
    if (!reply) return null;
    const question = list.find((q) => q.key === reply.key);
    const text =
        reply.outcome !== "answered"
            ? OUTCOMES[reply.outcome]
            : question && stageOf(question) === "answered"
              ? answerText(question)
              : (reply.label ?? OUTCOMES.answered);
    const number = $numbers.get(reply.key);
    return (
        <section aria-label="Answer" className="flex flex-col gap-2">
            <div className="flex items-center gap-3">
                {number !== undefined && <Disc number={number} />}
                <p className="min-w-0 flex-1 break-words leading-tight">
                    <span className="text-[13px] text-muted-foreground">
                        The answer
                    </span>
                    <b className="block text-[20px]">{text}</b>
                    <span className="text-[13px] text-muted-foreground">
                        {question ? questionTitle(question) : ask?.label}
                    </span>
                </p>
            </div>
            {reply.outcome === "answered" && !!reply.photos?.length && (
                <Pictures photos={reply.photos} />
            )}
        </section>
    );
};
