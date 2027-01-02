/** Old questions: what goes with a new game area, and when leaving a room. */
import { computed } from "nanostores";

import { questions } from "@/lib/context";
import { startNewRound } from "@/lib/share/roomSession";

import { asks, gameClock, isLocked, photoDrafts } from "./ledger";

/** Questions on the map, and photo questions, which are only records. */
export const oldQuestions = computed(
    [questions, asks, photoDrafts],
    (list, asked, drafts) =>
        list.length +
        drafts.length +
        asked.filter((a) => !list.some((q) => q.key === a.key)).length,
);

const counted = (n: number) => `${n} question${n === 1 ? "" : "s"}`;

/** Whether switching role on one phone could cost something: ask then. */
export const switchLoses = computed(
    [oldQuestions, gameClock],
    (count, clock) => count > 0 || !!clock,
);

/** What a new game area costs: "3 questions and the clock"; null for nothing. */
export const lostWithArea = computed(
    [oldQuestions, gameClock],
    (count, clock) =>
        [count > 0 && counted(count), clock && "the clock"]
            .filter(Boolean)
            .join(" and ") || null,
);

/**
 * Questions about one place mean nothing in another: a new area is a new round,
 * for everybody in the room. Results stay. Never while a game runs.
 */
export const clearForNewArea = () => {
    if (isLocked.get() || !lostWithArea.get()) return;
    startNewRound();
};
