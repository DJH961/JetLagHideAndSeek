/**
 * "There is none": the answer of matching and measuring questions about
 * something which the game area does not have. It rules nothing out, and the
 * hiders still draw their cards. Pure, see `questions/none.ts` for the search.
 */
import type { Question } from "@/maps/schema";

export const NONE_LABEL = "There is none";

const MAYBE_NONE = new Set([
    "admin-measure",
    "airport",
    "major-city",
    "city",
    "coastline",
    "water",
    "highspeed-measure-shinkansen",
    "mcdonalds",
    "seven11",
]);

/** Whether a question is about places which an area can lack. */
export const canBeNone = (question: Question) =>
    (question.id === "matching" || question.id === "measuring") &&
    (MAYBE_NONE.has(question.data.type) ||
        question.data.type.endsWith("-full"));

/** A leftover from an earlier subject of the question does not count. */
export const isNone = (question: Question) =>
    canBeNone(question) && !!(question.data as { none?: boolean }).none;
