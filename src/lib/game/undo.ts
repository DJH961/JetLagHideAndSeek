/**
 * Takes back a misclick without asking the other side, for as long as the house
 * rules allow. Only in a room.
 */
import { questions, updateQuestionData } from "@/lib/context";
import { hider } from "@/lib/hider";
import { questionNumber } from "@/lib/numbering";
import { stageOf } from "@/lib/share/gameRoom";
import { room, takeBackQuestion } from "@/lib/share/roomSession";

import {
    askOf,
    asks,
    gameNow,
    houseRules,
    isPhotoKey,
    records,
    replyOf,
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
    return left(ask.at, now);
};

/** A map question becomes a draft again, a photo question is removed. */
export const undoAsk = (key: number) => {
    if (!askUndoLeft(key)) return false;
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
            ...(photo ? { [`q:ask-${key}`]: null } : {}),
        },
        soon,
    );
    if (!photo) takeBackQuestion(key);
    return true;
};

/**
 * For hiders: how long the reply can still be taken back, in ms. Nothing once
 * the seekers have asked or drawn another question after it.
 */
export const replyUndoLeft = (key: number, now = gameNow()) => {
    const session = room.get();
    const told = replyOf(key);
    if (!session || !hider.get().enabled || !told || !askOf(key)) return 0;
    if (asks.get().some((a) => a.key !== key && a.at > told.at)) return 0;
    // Once the next question is drawn, the game has moved on
    const drawn = Object.entries(records.get()).some(
        ([name, value]) =>
            name.startsWith(`q:draw-${key}_`) &&
            (value as { reply: number }).reply === told.at,
    );
    return drawn ? 0 : left(told.at, now);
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
