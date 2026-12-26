import { useStore } from "@nanostores/react";
import { atom } from "nanostores";

import { updateQuestionData } from "@/lib/context";

import { BUTTON } from "./shared";

/**
 * Copying the current question into a custom one needs a lookup. State lives
 * outside the cards, so the user can close or leave the card meanwhile.
 */
type Prefill = {
    load: () => Promise<Record<string, unknown>>;
    failed: boolean;
};

const prefills = atom<Record<number, Prefill>>({});

const setPrefill = (key: number, prefill: Prefill | null) => {
    const next = { ...prefills.get() };
    if (prefill) next[key] = prefill;
    else delete next[key];
    prefills.set(next);
};

export const cancelPrefill = (key: number) => setPrefill(key, null);

export const runPrefill = async (key: number, load: Prefill["load"]) => {
    const prefill = { load, failed: false };
    setPrefill(key, prefill);

    try {
        const patch = await load();
        if (prefills.get()[key] !== prefill) return;
        setPrefill(key, null);
        updateQuestionData(key, patch); // No-op if the question was deleted
    } catch (error) {
        console.log(error);
        if (prefills.get()[key] !== prefill) return;
        setPrefill(key, { load, failed: true });
    }
};

export const PrefillStatus = ({ questionKey }: { questionKey: number }) => {
    const prefill = useStore(prefills)[questionKey];
    if (!prefill) return null;

    return (
        <div
            className="flex flex-wrap items-center gap-2 text-[13px]"
            role="status"
        >
            {!prefill.failed && (
                <span
                    aria-hidden
                    className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
                />
            )}
            <span className="min-w-0 flex-1">
                {prefill.failed
                    ? "Could not copy the current question."
                    : "Copying the current question…"}
            </span>
            {prefill.failed && (
                <button
                    type="button"
                    className={BUTTON}
                    onClick={() => runPrefill(questionKey, prefill.load)}
                >
                    Retry
                </button>
            )}
            <button
                type="button"
                className={BUTTON}
                onClick={() => cancelPrefill(questionKey)}
            >
                Cancel
            </button>
        </div>
    );
};
