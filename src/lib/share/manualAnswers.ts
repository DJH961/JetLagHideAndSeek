/**
 * What a seeker's tap on an answer does in a room. Before the question is sent
 * it is only a try; afterwards it enters the answer, which counts at once and
 * which the hiders confirm or correct when they can.
 */
import { atom, computed } from "nanostores";
import { toast } from "react-toastify";

import { aimOf, isParked } from "@/lib/aim";
import { questions } from "@/lib/context";
import { enterReply, replyOf, withdrawEntered } from "@/lib/game/ledger";
import { isAlone } from "@/lib/game/requests";
import { stopForPause, stopForRest } from "@/lib/game/resting";
import { hider } from "@/lib/hider";
import { answerChoices } from "@/maps/answers";
import type { Question } from "@/maps/schema";

import { roundCount } from "./gameEvents";
import { stageOf } from "./gameRoom";
import { room } from "./roomSession";

/** Questions whose answer a seeker chose to enter by hand, in a room. */
export const manualAnswers = atom<number[]>([]);

export const enterAnswer = (questionKey: number) =>
    manualAnswers.set([...manualAnswers.get(), questionKey]);

/**
 * The answer tried on a draft, by question key: what would remain. On this
 * phone only, never on the question.
 */
export const triedAnswers = atom<Record<number, string>>({});

// A try ends with sending the question
questions.listen((all) => {
    const tried = Object.entries(triedAnswers.get());
    const left = tried.filter(([key]) =>
        all.some((q) => q.key === Number(key) && stageOf(q) === "draft"),
    );
    if (left.length < tried.length) {
        triedAnswers.set(Object.fromEntries(left));
    }
});
roundCount.listen(() => {
    triedAnswers.set({});
    manualAnswers.set([]);
});

/* What if: each tried answer builds on those tried before it */

/** Under way the end is not known yet: what counts is where they want to go. */
export const planned = (question: Question): Question => {
    if (question.id !== "thermometer" || !isParked(question.data)) {
        return question;
    }
    const aim = aimOf(question.data);
    return aim
        ? {
              ...question,
              data: { ...question.data, latB: aim.lat, lngB: aim.lng },
          }
        : question;
};

/** Neither an end nor an aim, so there is nothing to split at. */
export const hasNoWay = (question: Question) => {
    const { id, data } = planned(question);
    return id === "thermometer" && isParked(data);
};

export interface Assumption {
    question: Question;
    answerId: string;
}

/** The drafts in the order their answers were first tried. */
let order: number[] = [];
const inOrder = (tried: Record<number, string>) => {
    order = [
        ...order.filter((key) => key in tried),
        ...Object.keys(tried)
            .map(Number)
            .filter((key) => !order.includes(key)),
    ];
    return order;
};
triedAnswers.listen(inOrder);
// Alone an answer is picked, not tried
room.listen((session) => {
    if (!session && Object.keys(triedAnswers.get()).length) {
        triedAnswers.set({});
    }
});

/** The answers assumed now, the first one first. Never for hiders. */
export const chain = computed(
    [triedAnswers, questions, hider],
    (tried, all, { enabled }): Assumption[] =>
        enabled
            ? []
            : inOrder(tried).flatMap((key) => {
                  const question = all.find((q) => q.key === key);
                  return question &&
                      stageOf(question) === "draft" &&
                      !question.data.hidden &&
                      !hasNoWay(question)
                      ? [{ question, answerId: tried[key] }]
                      : [];
              }),
);

/** What a draft builds on: all others, or those tried before it. */
export const assumedBefore = (key: number, list = chain.get()) => {
    const at = list.findIndex((x) => x.question.key === key);
    return at < 0 ? list : list.slice(0, at);
};

export const clearAssumptions = () => triedAnswers.set({});

export type AnswerUse = "pick" | "try" | "enter" | "none";

export const answerUse = (question: Question): AnswerUse => {
    if (!room.get() || hider.get().enabled) return "pick";
    const stage = stageOf(question);
    if (stage === "draft") return "try";
    if (stage === "submitted") {
        // Without hiders there is nothing to wait for
        return isAlone() || manualAnswers.get().includes(question.key)
            ? "enter"
            : "none";
    }
    // Entered by a seeker, it may be changed until a hider has had a say
    if (replyOf(question.key)?.entered) return "enter";
    return isAlone() ? "pick" : "none";
};

/** Whether a tap may write the answer on the question itself. */
export const canPickAnswer = (questionKey: number) => {
    const question = questions.get().find((q) => q.key === questionKey);
    return !question || answerUse(question) === "pick";
};

/** Enters the answer the seekers were given; null takes it off again. */
const enter = async (key: number, answerId: string | null, label: string) => {
    if (answerId === null) {
        withdrawEntered(key);
        return;
    }
    const question = questions.get().find((q) => q.key === key);
    if (!question) return;
    try {
        const choice = (await answerChoices(question)).find(
            (x) => x.id === answerId,
        );
        // A hider's answer or a take back may have come meanwhile
        const now = questions.get().find((q) => q.key === key);
        if (choice && now && answerUse(now) === "enter") {
            enterReply(key, choice.patch, label);
        }
    } catch (error) {
        console.log(error);
        toast.error("Could not save the answer. Try again.", {
            toastId: "answer-error",
        });
    }
};

/**
 * A tap on an answer, on the card or the map. False when it does nothing
 * here, so that the caller can say why.
 */
export const offerAnswer = (
    key: number,
    answerId: string | null,
    label: string,
    pick: (key: number, answerId: string | null) => void,
): boolean => {
    const question = questions.get().find((q) => q.key === key);
    const use = question ? answerUse(question) : "pick";
    if (use !== "none" && (use === "try" ? stopForRest() : stopForPause())) {
        return true;
    }
    if (use === "pick") pick(key, answerId);
    else if (use === "try") {
        const tried = { ...triedAnswers.get() };
        if (answerId === null || tried[key] === answerId) delete tried[key];
        else tried[key] = answerId;
        triedAnswers.set(tried);
    } else if (use === "enter") void enter(key, answerId, label);
    return use !== "none";
};
