/** For hiders: that they may pick another answer than the app worked out. */
import { useStore } from "@nanostores/react";

import { gameNow, replies } from "@/lib/game/ledger";
import { hider } from "@/lib/hider";
import { hiderAnswers, holdPicks } from "@/lib/hiderController";
import { room } from "@/lib/share/roomSession";
import { currentAnswerId } from "@/maps/answers";
import type { Question } from "@/maps/schema";

/** The answer the app worked out, for a hider; else null. */
export const useAppAnswer = (question: Question) => {
    const hiding = useStore(hider).enabled;
    const entry = useStore(hiderAnswers)[question.key];
    const answer = entry?.state === "ready" ? entry.answer : entry?.previous;
    return hiding && answer?.status === "ok" ? answer.answerId : null;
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

export const AppAnswerMark = () => (
    <span className="text-xs font-normal">App&apos;s answer</span>
);
