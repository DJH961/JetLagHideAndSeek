import { map } from "nanostores";

import type { PossibleAnswer } from "@/maps/answers";

export interface AnswerPreview extends PossibleAnswer {
    /** Share of the area left by all other questions, 0 to 1. */
    share: number;
    /** Stations left with this answer; null while no stations are loaded. */
    stations: number | null;
}

/**
 * Possible answers by question key, kept up to date for every visible
 * question that isn't answered yet, plus the focused one.
 */
export const answerPreviews = map<
    Record<
        number,
        | { state: "loading" }
        | { state: "error"; message: string }
        | { state: "ready"; answers: AnswerPreview[] }
    >
>({});

/** Saves an answer, or removes it with null. */
export const pickAnswer = (
    _questionKey: number,
    _answerId: string | null,
): void => {
    throw new Error("Not implemented");
};

/** Starts keeping `answerPreviews` and `mapOverlays.answers` up to date. */
export const startAnswerPreviews = (): (() => void) => {
    throw new Error("Not implemented");
};
