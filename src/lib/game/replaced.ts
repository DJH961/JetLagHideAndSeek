/**
 * A randomized question was never asked: once the drawn one is there, that one
 * stands for both. Until then, or when it is gone again, the old one stays.
 */
import { computed } from "nanostores";

import { focusedQuestion } from "@/lib/appearance";
import { questions } from "@/lib/context";

import { draws } from "./draw";
import { asks } from "./ledger";

/** Key of the randomized question to that of the drawn one on this phone. */
export const replaced = computed(
    [draws, questions, asks],
    (all, list, asked) => {
        const here = new Set([
            ...list.map((q) => q.key),
            ...asked.filter((a) => a.type === "photo").map((a) => a.key),
        ]);
        return new Map(
            [...all.values()]
                .filter((draw) => here.has(draw.key))
                .map((draw) => [draw.from, draw.key]),
        );
    },
);

/** The question which stands for this one now, over every randomize. */
export const standsFor = (key: number) => {
    const map = replaced.get();
    const seen = new Set<number>();
    while (map.has(key) && !seen.has(key)) {
        seen.add(key);
        key = map.get(key)!;
    }
    return key;
};

export interface Original {
    key: number;
    label: string;
    /** The draw gave the same question once more. */
    again: boolean;
}

/** What a drawn question took the place of, the latest first. */
export const originals = computed(
    [replaced, draws, asks],
    (map, all, asked) => {
        const before = new Map([...map].map(([from, key]) => [key, from]));
        return (key: number) => {
            const found: Original[] = [];
            let from = before.get(key);
            while (from !== undefined && !found.some((x) => x.key === from)) {
                const old = asked.find((a) => a.key === from);
                const draw = all.get(from)!;
                found.push({
                    key: from,
                    label: old?.label ?? "another question",
                    again: old?.subject === draw.options[draw.index].subject,
                });
                from = before.get(from);
            }
            return found;
        };
    },
);

/** Notices and pins of the old one lead to the card which took its place. */
export const followReplaced = () => {
    const follow = (key: number | null) => {
        if (key === null) return;
        const now = standsFor(key);
        if (now !== key) focusedQuestion.set(now);
    };
    follow(focusedQuestion.get());
    return focusedQuestion.listen(follow);
};
