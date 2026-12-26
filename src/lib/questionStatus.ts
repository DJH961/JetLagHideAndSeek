import { atom } from "nanostores";

/**
 * What the map is currently doing for a question. Questions without an entry
 * are up to date. Replaces the old app-wide `isLoading` lock: nothing in the
 * UI may be disabled just because a question is loading.
 */
export type QuestionStatus =
    | { state: "loading" }
    /** Not applied to the map, so it never eliminates any area. */
    | { state: "error"; message: string }
    | { state: "cancelled" };

export const questionStatus = atom<Record<number, QuestionStatus>>({});

export const setQuestionStatus = (
    key: number,
    status: QuestionStatus | null,
) => {
    const next = { ...questionStatus.get() };
    if (status) next[key] = status;
    else delete next[key];
    questionStatus.set(next);
};

/** Emits the key of a question the user cancelled or wants to retry. */
export const questionCommand = atom<{
    key: number;
    action: "cancel" | "retry";
} | null>(null);

export const cancelQuestion = (key: number) =>
    questionCommand.set({ key, action: "cancel" });
export const retryQuestion = (key: number) =>
    questionCommand.set({ key, action: "retry" });
