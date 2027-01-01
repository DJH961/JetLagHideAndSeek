/**
 * Takes back a misclick without asking the other side, for as long as the house
 * rules allow; a held back answer until the deadline. A hider can do so without
 * a room too.
 */
import { questions, updateQuestionData } from "@/lib/context";
import { hider } from "@/lib/hider";
import { questionNumber } from "@/lib/numbering";
import { stageOf } from "@/lib/share/gameRoom";
import { room, takeBackQuestion } from "@/lib/share/roomSession";

import {
    askOf,
    asks,
    dueHooks,
    gameClock,
    gameNow,
    houseRules,
    isPhotoKey,
    nextPhotoKey,
    photoAsDraft,
    queue,
    records,
    replyOf,
    replyStart,
    undone,
    writeRecords,
} from "./ledger";
import { type Unasked, undoMs, type Undone } from "./model";

const soon = { soon: true };

const left = (from: number, now: number) => {
    const window = undoMs(houseRules.get());
    return Math.max(0, Math.min(window, from + window - now));
};

const numberOf = (key: number) =>
    questionNumber(questions.get(), key) || undefined;

/**
 * For seekers: how long the question can still be taken back alone, in ms.
 * Nothing once there is any reply, also one they must not know of yet.
 */
export const askUndoLeft = (key: number, now = gameNow()) => {
    const ask = askOf(key);
    if (!room.get() || hider.get().enabled || !ask || replyOf(key)) return 0;
    const question = questions.get().find((q) => q.key === key);
    if (question && stageOf(question) !== "submitted") return 0;
    return left(ask.start ?? ask.at, now);
};

/** It becomes a draft again, a photo question under a new key. */
const unask = (key: number) => {
    const photo = isPhotoKey(key);
    writeRecords(
        {
            [`q:unask-${key}`]: {
                key,
                asked: askOf(key)!.at,
                at: Math.round(gameNow()),
                number: numberOf(key),
            } satisfies Unasked,
            [`q:request-delete-${key}`]: null,
            [`q:request-back-${key}`]: null,
            ...(photo ? { ...photoAsDraft(key), [`q:ask-${key}`]: null } : {}),
        },
        soon,
    );
    if (!photo) takeBackQuestion(key);
};

export const undoAsk = (key: number) => {
    if (!askUndoLeft(key)) return false;
    unask(key);
    return true;
};

/** A question this long after an undo was not on its way when it happened. */
const CROSSING_MS = 2 * 60_000;

/**
 * The seekers asked the next question before they heard that the answer was
 * taken back: only one is open at a time, so the newer one waits its turn.
 */
const holdCrossed = (now: number) => {
    for (const u of undone.get()) {
        const first = askOf(u.key);
        if (first?.at !== u.asked || replyOf(u.key)) continue;
        if (now - u.at > 10 * 60_000) continue;
        // What was drawn after a randomize goes with its draw, see `draw.ts`
        const drawn = (
            records.get()[`q:drawdone-${u.key}`] as { key?: number } | undefined
        )?.key;
        for (const ask of asks.get()) {
            const crossed =
                ask.key !== u.key &&
                ask.key !== drawn &&
                ask.at > u.reply &&
                ask.at < u.at + CROSSING_MS &&
                !replyOf(ask.key);
            if (!crossed) continue;
            const photo = isPhotoKey(ask.key);
            const { subject, label } = ask;
            unask(ask.key);
            if (photo) {
                // A new key: the old one stands for what was taken back
                const again = {
                    key: nextPhotoKey(ask.key),
                    photo: { subject, label },
                };
                writeRecords({ "q:queue": again }, soon);
            } else if (!queue.get()) {
                writeRecords({ "q:queue": { key: ask.key } }, soon);
            }
        }
    }
};

dueHooks.push(holdCrossed);

/**
 * For hiders: how long the reply can still be taken back, in ms. Nothing once
 * the seekers have asked or drawn another question after it.
 */
export const replyUndoLeft = (key: number, now = gameNow()) => {
    const told = replyOf(key);
    // Without a clock nobody keeps replies
    if (!room.get() && !gameClock.get()) return 0;
    if (!hider.get().enabled || !told || !askOf(key)) return 0;
    // The seekers entered it: the hiders confirm or correct it
    if (told.entered) return 0;
    // Nothing has been seen of a held back answer, so it can go until then
    if (told.revealAt > now && told.revealAt > told.at) {
        return told.revealAt - now;
    }
    if (asks.get().some((a) => a.key !== key && a.at > told.at)) return 0;
    // Once the next question is drawn, the game has moved on
    const drawn = Object.entries(records.get()).some(
        ([name, value]) =>
            name.startsWith(`q:draw-${key}_`) &&
            (value as { reply: number }).reply === told.at,
    );
    return drawn ? 0 : left(replyStart(told), now);
};

/** The question waits for an answer again, asked when it was. */
export const undoReply = (key: number) => {
    if (!replyUndoLeft(key)) return false;
    const told = replyOf(key)!;
    const asked = askOf(key)!.at;
    const before = records.get()[`q:undo-${key}`] as Undone | undefined;
    const now = Math.round(gameNow());
    // The record first, or a held back answer would be put on the question
    writeRecords(
        {
            [`q:undo-${key}`]: {
                key,
                asked,
                reply: told.at,
                at: now,
                shown: told.revealAt <= now,
                number: numberOf(key),
                drawnAt:
                    told.drawnAt ??
                    (before?.asked === asked ? before.drawnAt : undefined),
            } satisfies Undone,
            [`q:reply-${key}`]: null,
        },
        soon,
    );
    const sent = { ...hider.get().sent };
    delete sent[key];
    hider.set({ ...hider.get(), sent });
    const question = questions.get().find((q) => q.key === key);
    if (question && stageOf(question) === "answered") {
        updateQuestionData(key, { answered: false });
    }
    return true;
};
