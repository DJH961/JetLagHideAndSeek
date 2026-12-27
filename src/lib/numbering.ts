/**
 * The one numbering of questions, the same on every phone: what was asked, in
 * the order asked and with the photo questions, then the drafts (which hiders
 * do not see) in list order.
 */
import { computed } from "nanostores";

import { questions } from "@/lib/context";
import { asks } from "@/lib/game/ledger";
import type { Ask } from "@/lib/game/model";
import { numberWith } from "@/lib/questionStyle";
import type { Questions } from "@/maps/schema";

export const numberQuestions = (
    list: Questions,
    /** Oldest first, as in `asks`. */
    asked: Pick<Ask, "key" | "type" | "at">[],
): Map<number, number> => {
    // Without photos or a time of asking, the place in the list says it all
    const timed = asked.some((a) => a.type === "photo" || a.at > 0);
    const keys = new Set([
        ...(timed ? asked.map((a) => a.key) : []),
        ...list.map((q) => q.key),
    ]);
    return new Map([...keys].map((key, i) => [key, i + 1]));
};

let memo:
    | { list: Questions; asked: Ask[]; found: Map<number, number> }
    | undefined;

/** Worked out once per change; the same map while no number changes. */
export const numbersOf = (list: Questions) => {
    const asked = asks.get();
    if (memo?.list !== list || memo.asked !== asked) {
        const next = numberQuestions(list, asked);
        const old = memo?.found;
        const same =
            old?.size === next.size &&
            [...next].every(([key, number]) => old.get(key) === number);
        memo = { list, asked, found: same ? old! : next };
    }
    return memo.found;
};

/** 0 for a question which is nowhere, such as the one of the tutorial. */
export const questionNumber = (list: Questions, key: number) =>
    numbersOf(list).get(key) ?? 0;
numberWith(questionNumber);

/** For components: changes only when a number does. */
export const numbers = computed([questions, asks], (list) => numbersOf(list));
