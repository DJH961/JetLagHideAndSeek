/**
 * What played curses do to the questions. All is worked out from the curse, the
 * questions asked and nothing else, so that every phone comes to the same.
 */
import { persistentAtom } from "@nanostores/persistent";

import { questions } from "@/lib/context";
import type { GameSize } from "@/lib/edition";
import { QUESTION_LABELS } from "@/lib/questionStyle";

import {
    asks,
    curses,
    gameClock,
    gameNow,
    houseRules,
    records,
    replies,
    undone,
    writeRecords,
} from "./ledger";
import {
    type Ask,
    type CardEffect,
    type Curse,
    type DrawMark,
    type Reply,
    undoMs,
} from "./model";
import { type AskType, askTypes, isNo } from "./rules";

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

/** The answer as fields of the question; null while the seekers have none. */
const answerOf = (key: number): Record<string, unknown> | null => {
    const reply = replies.get().find((r) => r.key === key);
    if (!reply || reply.outcome !== "answered") return null;
    if (reply.patch) return reply.patch;
    const question = questions.get().find((q) => q.key === key);
    return question && question.data.answered !== false ? question.data : null;
};

/** Whether the seekers got a "no" to it; false for all without yes and no. */
export const wasNo = (ask: Pick<Ask, "key" | "type">) => {
    const answer = answerOf(ask.key);
    return !!answer && isNo(ask.type, answer);
};

const isShown = (key: number) =>
    replies.get().some((r) => r.key === key && r.revealAt <= gameNow());

/** A Bermuda Triangle ends with the first radar which hits. */
const wasHit = (curse: Curse) =>
    asks
        .get()
        .some(
            (ask) =>
                ask.type === "radius" &&
                ask.at > curse.at &&
                isShown(ask.key) &&
                answerOf(ask.key)?.within === true,
        );

const inTriangle = () =>
    curses
        .get()
        .find(
            (c) =>
                c.card === "bermuda-triangle" &&
                c.liftedAt === undefined &&
                !wasHit(c),
        );

/** While it lasts, any radar may be asked as often as they like. */
export const freeRadars = () => !!inTriangle();

/** Whether all its questions were asked and replied to. */
export const isSpent = (curse: Curse) =>
    (curse.card === "bermuda-triangle" && wasHit(curse)) ||
    (questionsLeft(curse) === 0 &&
        countedBy(curse).every((ask) => isShown(ask.key)));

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

/** The order is part of what every phone works out the same way. */
const TYPES: AskType[] = [
    "matching",
    "measuring",
    "thermometer",
    "radius",
    "tentacles",
    "photo",
    "weather",
];

const sizeOfGame = () =>
    (records.get()["q:game"] as { size?: GameSize } | undefined)?.size;

/** The category Spotty Memory has off now; drawn anew after every question. */
export const offType = (curse: Curse): AskType => {
    const inPlay = askTypes(sizeOfGame(), houseRules.get());
    const types = TYPES.filter((t) => inPlay.includes(t));
    return types[
        hashOf(`${curse.id}:${askedSince(curse).length}`) % types.length
    ];
};

/** The name of the curse which keeps this question from being asked. */
export const bannedBy = (subject: string) => {
    const type = subject.split(":")[0];
    if (type !== "photo" && type !== "radius") {
        const triangle = inTriangle();
        if (triangle) return triangle.name;
    }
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
    /** Entered by hand, for a real die: who did, in a room. */
    typed?: { name?: string };
}

/** Record `q:die-<curse>:<question>`: what a real die showed instead. */
const dieKey = (curse: string, key: number) => `q:die-${curse}:${key}`;

export const rollsFor = (key: number): Roll[] =>
    (["void", "chasm"] as const).flatMap((card) => {
        const curse = cursedBy(card, key);
        // A drawn question has had its roll
        if (!curse || originOf(key) !== key) return [];
        const typed = records.get()[dieKey(curse.id, key)] as
            | { value: number; name?: string }
            | undefined;
        const value = typed?.value ?? 1 + (hashOf(`${curse.id}:${key}`) % 6);
        const outcome = value <= 4 ? DICE[card] : null;
        return [
            {
                curse,
                value,
                outcome,
                ...(typed && { typed: { name: typed.name } }),
            },
        ];
    });

const hasDraw = (key: number) =>
    Object.keys(records.get()).some((name) =>
        name.startsWith(`q:draw-${key}_`),
    );

/** The reply is what the die made of it, not what a hider said. */
const byDie = (reply: Reply, ask: Ask) =>
    reply.at === ask.at + 1 && reply.outcome !== "answered";

/**
 * How long the die of a question can still be entered by hand, in ms: until
 * somebody answers or a new question is drawn.
 */
export const dieFixLeft = (key: number, now = gameNow()) => {
    const ask = asks.get().find((a) => a.key === key);
    if (!ask || gameClock.get()?.foundAt != null) return 0;
    if (!rollsFor(key).length) return 0;
    const all = records.get();
    const reply = all[`q:reply-${key}`] as Reply | undefined;
    if (reply && !byDie(reply, ask)) return 0;
    // Vetoed, the next question may be on its way
    const next = asks.get().some((a) => a.key !== key && a.at > ask.at);
    if (hasDraw(key) || next) return 0;
    const window = undoMs(houseRules.get());
    return Math.max(0, Math.min(window, ask.at + window - now));
};

/** For both sides: a real die showed this for the question. */
export const setDie = (
    key: number,
    curse: string,
    value: number,
    name?: string,
) => {
    if (!dieFixLeft(key)) return false;
    // What becomes of the question then is for the hiders' phones, see below
    writeRecords(
        { [dieKey(curse, key)]: { value, ...(name && { name }) } },
        { soon: true },
    );
    return true;
};

const diceReply = (ask: Ask, outcome: "veto" | "randomize"): Reply => ({
    key: ask.key,
    outcome,
    at: ask.at + 1,
    revealAt: ask.at + 1,
    label: outcome === "veto" ? "Vetoed" : "Randomized",
    ...(outcome === "randomize" && {
        seed: hashOf(`${ask.key}-${ask.at}`),
    }),
});

const applied = new Set<string>();

/**
 * The replies the dice make, for hider phones. Each phone would write the very
 * same record, so that it counts once however many are awake.
 */
export const rolledReplies = () => {
    const out: Record<string, Reply | null> = {};
    if (gameClock.get()?.foundAt != null) return out;
    for (const ask of asks.get()) {
        const name = `q:reply-${ask.key}`;
        const rolls = rollsFor(ask.key);
        const outcome = rolls.find((r) => r.outcome)?.outcome ?? null;
        const typed = rolls.some((r) => r.typed);
        const id = `${ask.key}-${ask.at}-${typed ? outcome : ""}`;
        const reply = records.get()[name] as Reply | undefined;
        if (reply && typed && byDie(reply, ask)) {
            // A real die said something else than the one in the app
            if (outcome !== reply.outcome && !hasDraw(ask.key)) {
                out[name] = outcome ? diceReply(ask, outcome) : null;
            }
            continue;
        }
        if (applied.has(id) || reply || !outcome) continue;
        if (replies.get().some((r) => r.key === ask.key)) continue;
        // Taken back by hand, it stays so
        if (undone.get().some((u) => u.key === ask.key && u.asked === ask.at)) {
            continue;
        }
        applied.add(id);
        out[name] = diceReply(ask, outcome);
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

/** Played: it is over, unless the question or the answer is taken back. */
export const gildedUsed = (curse: string) => setSecret(`${curse}:used`, "yes");

/** The curse if this question is the secret one of this phone. */
export const gildedFor = (key: number) => {
    const ask = asks.get().find((a) => a.key === key);
    const paid = (curse: Curse) =>
        replies
            .get()
            .some(
                (r) =>
                    r.outcome === "veto" &&
                    r.reward &&
                    asks
                        .get()
                        .some(
                            (a) =>
                                a.key === r.key &&
                                a.at > curse.at &&
                                a.subject === ask?.subject,
                        ),
            );
    return (
        (ask &&
            curses
                .get()
                .find(
                    (curse) =>
                        curse.card === "gilded-inquiry" &&
                        (curse.liftedAt === undefined ||
                            !!secrets.get()[`${curse.id}:used`]) &&
                        ask.at > curse.at &&
                        secrets.get()[curse.id] === ask.subject &&
                        !paid(curse),
                )) ||
        null
    );
};

/** Under what a Soothsayer keeps the guess for the question asked as nth. */
const foreseenKey = (curse: Curse, nth: number) => `${curse.id}:${nth}`;

/** For the question which comes next. */
export const nextForeseen = (curse: Curse) =>
    foreseenKey(curse, askedSince(curse).length);

/** How a Soothsayer did with this question; undefined without a guess. */
const prophecyOf = (curse: Curse, origin: number) => {
    const told = curse.prophecies?.[origin];
    if (told) return told;
    const nth = askedSince(curse).findIndex((ask) => ask.key === origin);
    const foreseen = nth >= 0 && secrets.get()[foreseenKey(curse, nth)];
    if (!foreseen) return undefined;
    return askedSince(curse)[nth].subject === foreseen ? "right" : "wrong";
};

/** Records which tell the other hider phones how a prophecy went. */
export const toldProphecies = () =>
    Object.fromEntries(
        curses
            .get()
            .filter((c) => c.card === "soothsayer")
            .flatMap((c) => {
                const fresh = askedSince(c).flatMap(({ key }) => {
                    const prophecy = !c.prophecies?.[key] && prophecyOf(c, key);
                    return prophecy ? [[key, prophecy]] : [];
                });
                const prophecies = {
                    ...c.prophecies,
                    ...Object.fromEntries(fresh),
                };
                return fresh.length
                    ? [[`q:curse-${c.id}`, { ...c, prophecies }]]
                    : [];
            }),
    );

/* Cards */

/** As a Connoisseur names them. */
export const CATEGORY_NAMES: Record<AskType, string> = {
    ...QUESTION_LABELS,
    photo: "Photo",
};

const FREE = ["impressionable-consumer", "gilded-inquiry"];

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
    // What it cost to play these: the question after it is free
    const free = curses
        .get()
        .find(
            (c) =>
                FREE.includes(c.card ?? "") &&
                originOf(ask.key) ===
                    askedSince({ ...c, liftedAt: undefined })[0]?.key,
        );
    if (free) return { none: `Free question: ${free.name}` };
    const origin = originOf(ask.key);
    const prophecy = curses
        .get()
        .filter((c) => c.card === "soothsayer")
        .map((c) => prophecyOf(c, origin))
        .find(Boolean);
    if (prophecy === "wrong") return { none: "Soothsayer: guessed wrong" };
    const has = (card: string) => on.some((c) => c.card === card);
    if (ask.type === "photo" && has("beholder")) {
        return { none: "Beholder: photos are free" };
    }
    const fond = on.filter(
        (c) =>
            c.card === "connoisseur" &&
            c.values?.category === CATEGORY_NAMES[ask.type],
    ).length;
    return {
        extra: (cursedBy("overflowing-chalice", ask.key) ? 1 : 0) + fond,
        keepMore: has("beholder") ? 1 : 0,
        // Inside a Bermuda Triangle a miss costs nothing more
        no: !has("bermuda-triangle") && wasNo(ask),
        die: has("fortuna"),
        keepAll: on.some((c) => c.card === "divine-blessing"),
        triple: prophecy === "right",
    };
};
