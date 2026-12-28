/** For hiders: that they may pick another answer than the app worked out. */
import { useStore } from "@nanostores/react";

import { gameNow, replies, replyOf, sentReplies } from "@/lib/game/ledger";
import { hider, hidesLocation } from "@/lib/hider";
import { hiderAnswers, holdPicks } from "@/lib/hiderController";
import { numbers } from "@/lib/numbering";
import { stageOf } from "@/lib/share/gameRoom";
import { assumedBefore, chain, enterAnswer } from "@/lib/share/manualAnswers";
import { room } from "@/lib/share/roomSession";
import { scenario } from "@/lib/whatIf";
import { currentAnswerId } from "@/maps/answers";
import type { Question } from "@/maps/schema";

import { TEXT_BUTTON, useAnswerMode } from "./shared";

/** The answer the app worked out, for a hider; else null. */
export const useAppAnswer = (question: Question) => {
    const hiding = useStore(hider).enabled;
    const hidden = useStore(hidesLocation);
    const entry = useStore(hiderAnswers)[question.key];
    const answer = entry?.state === "ready" ? entry.answer : entry?.previous;
    return hiding && !hidden && answer?.status === "ok"
        ? answer.answerId
        : null;
};

/** What a tap on one of the answers below does. */
export const ByHandHint = ({ question }: { question: Question }) => {
    const known = useAppAnswer(question) !== null;
    const inRoom = !!useStore(room);
    const hiding = useStore(hider).enabled;
    const holds = !!useStore(holdPicks)[question.key];
    const reply = useStore(replies).find((r) => r.key === question.key);
    if (!hiding || (!known && !inRoom)) return null;
    const held = holds || (reply?.revealAt ?? 0) > gameNow();
    const picked = currentAnswerId(question) !== null;
    if (picked && !inRoom) return null;
    return (
        <p className="text-[13px]">
            {picked
                ? "Tap another answer to change what was sent."
                : inRoom
                  ? `${known ? "App wrong? " : ""}Tap the right answer. It is sent ${held ? "at the deadline" : "at once"}.`
                  : "App wrong? Pick the answer yourself."}
        </p>
    );
};

/** For seekers in a room: what a tap does, and whose word an answer is. */
export const RoomAnswerNote = ({ question }: { question: Question }) => {
    const { inRoom, use } = useAnswerMode(question);
    const hiding = useStore(hider).enabled;
    useStore(sentReplies);
    const assumed = useStore(chain);
    const steps = useStore(scenario)?.steps;
    const $numbers = useStore(numbers);
    if (!inRoom || hiding) return null;
    if (use === "try") {
        const before = assumedBefore(question.key, assumed);
        return (
            <p className="text-[13px]">
                {before.length > 0 && (
                    <b>
                        On top of{" "}
                        {before
                            .map(
                                (x) =>
                                    `Q${$numbers.get(x.question.key) ?? ""} ${steps?.find((s) => s.key === x.question.key)?.label ?? "…"}`,
                            )
                            .join(", ")}
                        .{" "}
                    </b>
                )}
                What if? Tap an answer, and your next drafts go on from there.
                Nothing is sent.
            </p>
        );
    }
    const by = replyOf(question.key)?.entered;
    if (by && stageOf(question) === "answered") {
        return (
            <p className="text-[13px] text-muted-foreground">
                Entered by {by}, not confirmed yet.
            </p>
        );
    }
    if (stageOf(question) !== "submitted") return null;
    return use === "none" ? (
        <button
            type="button"
            className={TEXT_BUTTON}
            onClick={() => enterAnswer(question.key)}
        >
            Enter the answer yourself
        </button>
    ) : (
        <p className="text-[13px]">
            Tap the answer you were given. It counts at once.
        </p>
    );
};

export const AppAnswerMark = () => (
    <span className="text-xs font-normal">App&apos;s answer</span>
);
