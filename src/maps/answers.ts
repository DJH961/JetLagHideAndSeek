import type { MapArea, Area } from "@/maps/engine";
import type { Question } from "@/maps/schema";

/** One answer the hider could give. */
export interface PossibleAnswer {
    /**
     * Stable within a question: "yes"/"no" for radius (inside/outside),
     * "warmer"/"colder", "same"/"different"/"shorter"/"longer",
     * "closer"/"further", and for tentacles the place id or "none".
     */
    id: string;
    /** Short text such as "Inside", "Warmer" or the place name. */
    label: string;
    /** Merged into `question.data` (with `answered: true`) when picked. */
    patch: Record<string, unknown>;
    color: string;
    /** Where the hider could be with this answer; null when impossible. */
    area: Area | null;
}

/**
 * Every possible answer with its area inside `mapData`. The areas together
 * cover `mapData` and don't overlap. Errors and aborts reject as in
 * `computeQuestionArea`.
 */
export const possibleAnswers = async (
    _question: Question,
    _mapData: MapArea,
    _signal?: AbortSignal,
): Promise<PossibleAnswer[]> => {
    throw new Error("Not implemented");
};

/** Id of the answer currently saved, or null while not answered. */
export const currentAnswerId = (_question: Question): string | null => {
    throw new Error("Not implemented");
};
