/**
 * Expert mode, a house rule: other questions and distances, more cards for a
 * "no", and no question twice before its category is used up. What is known of
 * the rules, and from where, is in `docs/expert-mode-rules.md`.
 */
import type { Ask, Reply } from "./model";
import type { AskType } from "./rules";

/**
 * What of a category cannot be asked now. Once every question in `book` was
 * asked, the category starts afresh. Randomized ones do not count, and vetoed
 * ones only if `vetoCounts`.
 */
export const usedUp = (
    type: AskType,
    asks: Ask[],
    replies: Reply[],
    book: string[],
    vetoCounts = true,
): Set<string> => {
    const uncounted = new Set(
        replies
            .filter(
                (r) =>
                    r.outcome === "randomize" ||
                    (r.outcome === "veto" && !vetoCounts),
            )
            .map((r) => r.key),
    );
    const used = new Set<string>();
    for (const ask of asks) {
        if (ask.type !== type || uncounted.has(ask.key)) continue;
        used.add(ask.subject);
        if (book.length > 0 && book.every((x) => used.has(x))) used.clear();
    }
    return used;
};
