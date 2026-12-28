/**
 * The one numbering of questions, the same on every phone: what was asked, in
 * the order asked and with the photo questions, then the drafts (which hiders
 * do not see) in list order. A question drawn after a randomize keeps the number
 * of the one it replaces.
 */
import { computed } from "nanostores";

import { questions } from "@/lib/context";
import { asks, records, sentReplies } from "@/lib/game/ledger";
import type { Ask } from "@/lib/game/model";
import { numberWith } from "@/lib/questionStyle";
import { room } from "@/lib/share/roomSession";
import type { Questions } from "@/maps/schema";

export const numberQuestions = (
    list: Questions,
    /** Oldest first, as in `asks`. */
    asked: Pick<Ask, "key" | "type" | "at">[],
    /** Drawn after a randomize: the key of the new one to that of the old. */
    drawn: ReadonlyMap<number, number> = new Map(),
): Map<number, number> => {
    // Without photos or a time of asking, the place in the list says it all
    const timed = asked.some((a) => a.type === "photo" || a.at > 0);
    const keys = new Set([
        ...(timed ? asked.map((a) => a.key) : []),
        ...list.map((q) => q.key),
    ]);
    const found = new Map<number, number>();
    let next = 0;
    const number = (key: number): number => {
        const known = found.get(key);
        if (known !== undefined) return known;
        const from = drawn.get(key);
        const own =
            from !== undefined && keys.has(from) ? number(from) : ++next;
        found.set(key, own);
        return own;
    };
    keys.forEach(number);
    return found;
};

/** The draws which count: the one which was asked, else the earliest. */
const drawnFrom = computed([records, sentReplies], (all, sent) => {
    const list = Object.entries(all)
        .filter(([name]) => name.startsWith("q:draw-"))
        .map(
            ([, value]) =>
                value as {
                    from: number;
                    reply: number;
                    key: number;
                    at: number;
                },
        )
        .sort((a, b) => a.at - b.at);
    const found = new Map<number, number>();
    for (const reply of sent) {
        if (reply.outcome !== "randomize") continue;
        const mine = list.filter(
            (x) => x.from === reply.key && x.reply === reply.at,
        );
        const mark = all[`q:drawdone-${reply.key}`] as
            | { key?: number }
            | undefined;
        const draw = mine.find((x) => x.key === mark?.key) ?? mine[0];
        if (draw) found.set(draw.key, draw.from);
    }
    return found;
});

let memo:
    | {
          list: Questions;
          asked: Ask[];
          drawn: Map<number, number>;
          inRoom: boolean;
          found: Map<number, number>;
      }
    | undefined;

/** Worked out once per change; the same map while no number changes. */
export const numbersOf = (list: Questions) => {
    const asked = asks.get();
    const drawn = drawnFrom.get();
    const inRoom = !!room.get();
    if (
        memo?.list !== list ||
        memo.asked !== asked ||
        memo.drawn !== drawn ||
        memo.inRoom !== inRoom
    ) {
        // In a room all that was asked has a time. An answer without one was
        // never sent, so it must not count as the first question.
        const real = inRoom
            ? asked.filter((a) => a.type === "photo" || a.at > 0)
            : asked;
        // Circles of a curse get a number of their own, at their time
        const drawnByCurse = list.flatMap((q) => {
            const { curse, submittedAt = 0 } = q.data as {
                curse?: string;
                submittedAt?: number;
            };
            return curse ? [{ key: q.key, type: q.id, at: submittedAt }] : [];
        });
        const next = numberQuestions(
            list,
            drawnByCurse.length
                ? [...real, ...drawnByCurse].sort((a, b) => a.at - b.at)
                : real,
            drawn,
        );
        const old = memo?.found;
        const same =
            old?.size === next.size &&
            [...next].every(([key, number]) => old.get(key) === number);
        memo = { list, asked, drawn, inRoom, found: same ? old! : next };
    }
    return memo.found;
};

/** 0 for a question which is nowhere, such as the one of the tutorial. */
export const questionNumber = (list: Questions, key: number) =>
    numbersOf(list).get(key) ?? 0;
numberWith(questionNumber);

/** For components: changes only when a number does. */
export const numbers = computed([questions, asks, drawnFrom], (list) =>
    numbersOf(list),
);
