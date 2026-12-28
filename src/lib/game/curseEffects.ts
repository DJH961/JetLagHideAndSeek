/**
 * What played curses do to the questions. All is worked out from the curse, the
 * questions asked and nothing else, so that every phone comes to the same.
 */
import { persistentAtom } from "@nanostores/persistent";

import type { GameSize } from "@/lib/edition";

import {
    asks,
    curses,
    gameClock,
    gameNow,
    houseRules,
    records,
    replies,
    undone,
} from "./ledger";
import type { Ask, CardEffect, Curse, DrawMark, Reply } from "./model";
import { type AskType, hasTentacles } from "./rules";

/**
 * What a curse such as Tiny Home does to the zones. `others`: how many more
 * change them now; they apply one after the other, `radius` is with all.
 */
export const zoneText = (factor: number, others: number, radius: string) =>
    others > 0
        ? `${factor === 0.5 ? "Halves the hiding zones" : `Makes the hiding zones ${factor} times as wide`}. With the other curse${others > 1 ? "s" : ""}: radius ${radius}`
        : `Hiding zones are now ${factor === 0.5 ? "half" : `${factor} times`} as wide: radius ${radius}`;

/** For a randomized question, the key of the drawn one by that of the old. */
const drawn = () => {
    const all = new Map<number | undefined, number>();
    for (const [name, value] of Object.entries(records.get())) {
        // The draw itself, and the mark that it was asked
        const from = /^q:draw(?:done)?-([^_]+)/.exec(name)?.[1];
        const { key } = (value ?? {}) as DrawMark;
        if (from && key !== undefined) all.set(key, Number(from));
    }
    return all;
};

/** The question which this one stands in for, or itself. */
export const originOf = (key: number) => drawn().get(key) ?? key;

/**
 * The questions asked while a curse was on, oldest first; without those drawn
 * in place of a randomized one.
 */
export const askedSince = (curse: Curse): Ask[] => {
    const stand = drawn();
    return asks
        .get()
        .filter(
            (ask) =>
                ask.at > curse.at &&
                (curse.liftedAt === undefined || ask.at < curse.liftedAt) &&
                !stand.has(ask.key),
        );
};

/** The questions a curse for so many of them is about. */
export const countedBy = (curse: Curse) =>
    askedSince(curse).slice(0, curse.questions ?? 0);

export const questionsLeft = (curse: Curse) =>
    curse.questions === undefined
        ? null
        : curse.questions - countedBy(curse).length;

/** Whether all its questions were asked and replied to. */
export const isSpent = (curse: Curse) =>
    questionsLeft(curse) === 0 &&
    countedBy(curse).every((ask) =>
        replies.get().some((r) => r.key === ask.key && r.revealAt <= gameNow()),
    );

/** Whether the curse of this card counts for this question. */
export const cursedBy = (card: string, key: number) => {
    const origin = originOf(key);
    return curses
        .get()
        .find(
            (curse) =>
                curse.card === card &&
                countedBy(curse).some((ask) => ask.key === origin),
        );
};

/* Categories and questions which are off */

export const hashOf = (text: string) => {
    let hash = 2166136261;
    for (const char of text) {
        hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    }
    // Spread, so that neighbouring texts do not give neighbouring numbers
    hash ^= hash >>> 13;
    hash = Math.imul(hash, 0x5bd1e995);
    return (hash ^ (hash >>> 15)) >>> 0;
};

const TYPES: AskType[] = [
    "matching",
    "measuring",
    "thermometer",
    "radius",
    "tentacles",
    "photo",
];

const sizeOfGame = () =>
    (records.get()["q:game"] as { size?: GameSize } | undefined)?.size;

/** The category Spotty Memory has off now; drawn anew after every question. */
export const offType = (curse: Curse): AskType => {
    const types = hasTentacles(sizeOfGame(), houseRules.get())
        ? TYPES
        : TYPES.filter((t) => t !== "tentacles");
    return types[
        hashOf(`${curse.id}:${askedSince(curse).length}`) % types.length
    ];
};

/** The name of the curse which keeps this question from being asked. */
export const bannedBy = (subject: string) => {
    const type = subject.split(":")[0];
    return (
        curses
            .get()
            .find(
                (curse) =>
                    curse.liftedAt === undefined &&
                    (curse.banned?.includes(subject) ||
                        (curse.card === "spotty-memory" &&
                            offType(curse) === type)),
            )?.name ?? null
    );
};

/* A die for each of the next questions */

const DICE = { void: "veto", chasm: "randomize" } as const;

export interface Roll {
    curse: Curse;
    value: number;
    /** What the die does by itself; null from 5 up. */
    outcome: "veto" | "randomize" | null;
}

export const rollsFor = (key: number): Roll[] =>
    (["void", "chasm"] as const).flatMap((card) => {
        const curse = cursedBy(card, key);
        // A drawn question has had its roll
        if (!curse || originOf(key) !== key) return [];
        const value = 1 + (hashOf(`${curse.id}:${key}`) % 6);
        return [{ curse, value, outcome: value <= 4 ? DICE[card] : null }];
    });

const applied = new Set<string>();

/**
 * The replies the dice make, for hider phones. Each phone would write the very
 * same record, so that it counts once however many are awake.
 */
export const rolledReplies = () => {
    const out: Record<string, Reply> = {};
    if (gameClock.get()?.foundAt != null) return out;
    for (const ask of asks.get()) {
        const name = `q:reply-${ask.key}`;
        const id = `${ask.key}-${ask.at}`;
        if (applied.has(id) || records.get()[name]) continue;
        if (replies.get().some((r) => r.key === ask.key)) continue;
        // Taken back by hand, it stays so
        if (undone.get().some((u) => u.key === ask.key && u.asked === ask.at)) {
            continue;
        }
        const outcome = rollsFor(ask.key).find((r) => r.outcome)?.outcome;
        if (!outcome) continue;
        applied.add(id);
        out[name] = {
            key: ask.key,
            outcome,
            at: ask.at + 1,
            revealAt: ask.at + 1,
            label: outcome === "veto" ? "Vetoed" : "Randomized",
            ...(outcome === "randomize" && { seed: hashOf(id) }),
        };
    }
    return out;
};

/* What hiders keep on their phone: a secret or foreseen question */

export const secrets = persistentAtom<Record<string, string>>(
    "curseSecrets",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

export const setSecret = (curse: string, subject: string) =>
    secrets.set({ ...secrets.get(), [curse]: subject });

/** The curse if this question is the secret one of this phone. */
export const gildedFor = (key: number) => {
    const ask = asks.get().find((a) => a.key === key);
    return (
        (ask &&
            curses
                .get()
                .find(
                    (curse) =>
                        curse.card === "gilded-inquiry" &&
                        curse.liftedAt === undefined &&
                        ask.at > curse.at &&
                        secrets.get()[curse.id] === ask.subject,
                )) ||
        null
    );
};

/** What a Soothsayer comes to, once the next question is there. */
const prophecyOf = (curse: Curse) => {
    if (curse.prophecy) return curse.prophecy;
    const [next] = countedBy(curse);
    const foreseen = secrets.get()[curse.id];
    if (!next || !foreseen) return undefined;
    return next.subject === foreseen ? "right" : "wrong";
};

/** Records which tell the other hider phones how a prophecy went. */
export const toldProphecies = () =>
    Object.fromEntries(
        curses
            .get()
            .filter((c) => c.card === "soothsayer" && !c.prophecy)
            .flatMap((c) => {
                const prophecy = prophecyOf(c);
                return prophecy
                    ? [[`q:curse-${c.id}`, { ...c, prophecy }]]
                    : [];
            }),
    );

/* Cards */

export const cardEffect = (ask: Ask): CardEffect => {
    const on = curses
        .get()
        .filter(
            (c) =>
                c.at < ask.at &&
                (c.liftedAt === undefined || ask.at < c.liftedAt),
        );
    if (on.some((c) => c.card === "empty-mind")) {
        return { none: "Empty Mind: no more draws" };
    }
    const sooth = cursedBy("soothsayer", ask.key);
    const prophecy = sooth && prophecyOf(sooth);
    if (prophecy === "wrong") return { none: "Soothsayer: guessed wrong" };
    return {
        extra: cursedBy("overflowing-chalice", ask.key) ? 1 : 0,
        keepAll: on.some((c) => c.card === "divine-blessing"),
        triple: prophecy === "right",
    };
};
