import { atom } from "nanostores";

import { questions } from "@/lib/context";
import { hider } from "@/lib/hider";

import { stageOf } from "./gameRoom";
import { room } from "./roomSession";

/** Questions whose answer a seeker chose to enter by hand, in a room. */
export const manualAnswers = atom<number[]>([]);

export const enterAnswer = (questionKey: number) =>
    manualAnswers.set([...manualAnswers.get(), questionKey]);

/**
 * In a room, seekers only pick the answer of a question still open after asking
 * to. Also for picking outside the cards, such as on the map.
 */
export const canPickAnswer = (questionKey: number) => {
    if (!room.get() || hider.get().enabled) return true;
    if (manualAnswers.get().includes(questionKey)) return true;
    const question = questions.get().find((q) => q.key === questionKey);
    return !question || stageOf(question) === "answered";
};
