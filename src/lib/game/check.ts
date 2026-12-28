/**
 * Checking answers together. Seekers ask (`q:check`), every hider's phone works
 * the answers out again for its hider alone, and only what the hider then sends
 * reaches the seekers (`q:check-result`).
 *
 * What is sent gives nothing away: keys with "corrected" or "same", and "same"
 * covers right, impossible to check and left as it was alike, because "cannot
 * be checked" would hint at movement or the endgame. Uncheckable questions are
 * listed like the others, so that leaving one out says nothing either.
 */
import { persistentAtom } from "@nanostores/persistent";
import { GitCompare } from "lucide-react";
import { computed } from "nanostores";

import { noticeToast } from "@/components/game/NoticeToast";
import { pickAnswer } from "@/lib/answerPreviews";
import { panel, panelSize } from "@/lib/appearance";
import { hidingRadiusUnits, questions } from "@/lib/context";
import { hider, type HiderBasis, type HiderState } from "@/lib/hider";
import { stageOf } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { answerText, questionTitle } from "@/lib/share/send";
import { zoneRadius } from "@/lib/zoneRadius";
import { answerChoices, currentAnswerId } from "@/maps/answers";
import { determineHiderAnswer, questionHash } from "@/maps/hiderAnswer";
import type { Question, Questions } from "@/maps/schema";

import { gameNow, moves, records, replies, writeRecords } from "./ledger";
import type { Reply } from "./model";

export interface CheckRequest {
    id: string;
    at: number;
    /** Name of the seeker who asked. */
    by: string;
}

export type CheckStatus = "same" | "corrected";

export interface CheckResult {
    /** The request this answers; null when the hiders started on their own. */
    requestId: string | null;
    at: number;
    answers: { key: number; status: CheckStatus }[];
}

export const checkRequest = computed(
    records,
    (all) => (all["q:check"] as CheckRequest | undefined) ?? null,
);
export const checkResult = computed(
    records,
    (all) => (all["q:check-result"] as CheckResult | undefined) ?? null,
);

export const isPending = (
    request: CheckRequest | null,
    result: CheckResult | null,
) => !!request && result?.requestId !== request.id;

/** Answered questions; photos are not among them, vetoed ones never count. */
export const checkable = (list: Questions, sent: Reply[]) => {
    const left = new Set(
        sent.filter((r) => r.outcome !== "answered").map((r) => r.key),
    );
    // Answers from before the hiders moved were about another zone
    const since = moves.get().at(-1)?.at ?? -1;
    return list.filter(
        (q) =>
            stageOf(q) === "answered" &&
            !left.has(q.key) &&
            !(q.data as { curse?: string }).curse &&
            ((q.data as { submittedAt?: number }).submittedAt ?? Infinity) >
                since,
    );
};

export const requestCheck = (by: string) =>
    writeRecords(
        {
            "q:check": {
                id: Math.random().toString(36).slice(2, 10),
                at: Math.round(gameNow()),
                by,
            } satisfies CheckRequest,
        },
        { soon: true },
    );

const clockTime = (at: number) =>
    new Date(at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
    });

/** "All 6 answers checked at 14:20, 1 corrected". */
export const checkSummary = (result: CheckResult, total: number) => {
    const n = result.answers.length;
    const corrected = result.answers.filter(
        (a) => a.status === "corrected",
    ).length;
    const what =
        n >= total
            ? n === 1
                ? "1 answer"
                : `All ${n} answers`
            : `${n} of ${total} answers`;
    return `${what} checked at ${clockTime(result.at)}, ${corrected || "none"} corrected`;
};

/* ------------------------------------------------------- the hider's review */

/** One question as shown to the hider. Never leaves this phone. */
export interface CheckItem {
    key: number;
    /** Position in the list of questions, from 1. */
    number: number;
    title: string;
    /** The answer that stands. */
    standing: string;
    standingId: string | null;
    verdict: "right" | "wrong" | "unknown";
    /** The truthful answer, when wrong. */
    truth?: { answerId: string; label: string };
    /** Why it cannot be checked, or the numbers behind the verdict. */
    note?: string;
    /** The question differs from the one which was answered. */
    changed: boolean;
    choices: { id: string; label: string }[];
    basis: HiderBasis;
    hash: string;
}

export const MOVED = "Cannot be checked: you have moved since";
const NOT_KNOWN =
    "Cannot be checked: the spot used for this answer is not known";

export const reviewAnswer = async (
    question: Question,
    number: number,
    state: HiderState,
    signal?: AbortSignal,
): Promise<CheckItem> => {
    const sent = state.sent[question.key];
    const radius = zoneRadius.get();
    const unit = hidingRadiusUnits.get();
    // What was answered from the station stays based on it, and so on
    const used = sent
        ? {
              ...state,
              basisOverrides: {
                  ...state.basisOverrides,
                  [question.key]: sent.basis,
              },
          }
        : state;
    const answer = await determineHiderAnswer(
        question,
        used,
        radius,
        unit,
        signal,
    );
    const choices = await answerChoices(question, signal)
        .then((all) => all.map(({ id, label }) => ({ id, label })))
        .catch(() => []);
    // After the choices, which tell tentacle places apart
    const standingId = currentAnswerId(question);
    const item = {
        key: question.key,
        number,
        title: questionTitle(question),
        standing: answerText(question),
        standingId,
        changed: !!sent && sent.questionHash !== questionHash(question),
        choices,
        basis: answer.basis,
        hash: questionHash(question),
    };
    if (answer.status !== "ok") {
        return {
            ...item,
            verdict: "unknown",
            note: `Cannot be checked: ${answer.message}`,
        };
    }
    if (answer.answerId === standingId) {
        return { ...item, verdict: "right", note: answer.reason };
    }
    if (answer.basis === "spot") {
        // Where the hider was back then is not kept
        if (!sent) return { ...item, verdict: "unknown", note: NOT_KNOWN };
        if (state.spot!.updatedAt > sent.at) {
            return { ...item, verdict: "unknown", note: MOVED };
        }
    }
    return {
        ...item,
        verdict: "wrong",
        truth: { answerId: answer.answerId, label: answer.label },
        note: answer.reason,
    };
};

/** Wrong answers start as to be corrected. */
export const preselected = (items: CheckItem[]) =>
    Object.fromEntries(
        items.flatMap((x) => (x.truth ? [[x.key, x.truth.answerId]] : [])),
    ) as Record<number, string>;

/**
 * Applies the chosen corrections to the questions and tells the seekers which
 * changed. `picks` holds the new answer by key; a key without one is left.
 */
export const sendCheck = (
    items: CheckItem[],
    picks: Record<number, string>,
) => {
    const now = Math.round(gameNow());
    const sent = { ...hider.get().sent };
    const answers = items.flatMap((item): CheckResult["answers"] => {
        const question = questions.get().find((q) => q.key === item.key);
        if (!question) return [];
        const choice = item.choices.find((c) => c.id === picks[item.key]);
        // A question changed during the review has to be checked anew
        if (
            !choice ||
            choice.id === item.standingId ||
            questionHash(question) !== item.hash
        ) {
            return [{ key: item.key, status: "same" }];
        }
        pickAnswer(item.key, choice.id);
        sent[item.key] = {
            previousAnswerId: null,
            ...sent[item.key],
            answerId: choice.id,
            label: choice.label,
            basis: item.basis,
            at: Date.now(),
            questionHash: item.hash,
        };
        return [{ key: item.key, status: "corrected" }];
    });
    hider.set({ ...hider.get(), sent });

    const request = checkRequest.get();
    const before = checkResult.get();
    const all = checkable(questions.get(), replies.get());
    const covers = all.every((q) => answers.some((a) => a.key === q.key));
    const requestId =
        request && (covers || before?.requestId === request.id)
            ? request.id
            : null;

    // A second hider, or a later single question, adds to the same check
    const merged = new Map<number, CheckStatus>(
        requestId && before?.requestId === requestId
            ? before.answers.map((a) => [a.key, a.status])
            : [],
    );
    for (const { key, status } of answers) {
        if (merged.get(key) !== "corrected") merged.set(key, status);
    }

    writeRecords(
        {
            "q:check-result": {
                requestId,
                at: now,
                answers: [...merged].map(([key, status]) => ({ key, status })),
            } satisfies CheckResult,
        },
        { soon: true },
    );
};

/* ------------------------------------------------- what changed, to whom */

/** The answer of each question, and the one before it, as this phone saw. */
export type SeenAnswers = Record<number, { now: string; was?: string }>;

export const trackAnswers = (
    old: SeenAnswers,
    list: readonly Question[],
): SeenAnswers => {
    const next: SeenAnswers = {};
    for (const question of list) {
        if (question.data.answered === false) continue;
        const now = answerText(question);
        const before = old[question.key];
        next[question.key] =
            !before || before.now === now
                ? { ...before, now }
                : { now, was: before.now };
    }
    return next;
};

export const seenAnswers = persistentAtom<SeenAnswers>(
    "checkSeen",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

questions.subscribe((list) => {
    const next = trackAnswers(seenAnswers.get(), list);
    if (JSON.stringify(next) !== JSON.stringify(seenAnswers.get())) {
        seenAnswers.set(next);
    }
});

/** Older than this it is no news any more; the panel still shows it. */
const NEWS_MS = 10 * 60_000;

const notice = (id: string, text: string) => {
    navigator.vibrate?.(200);
    noticeToast(GitCompare, "Answer check", {
        detail: text,
        onOpen: () => {
            panelSize.set("half");
            panel.set("share");
        },
        toastId: id,
        autoClose: 8000,
    });
};

/** Toasts for the other side; returns how to stop. */
export const startCheckNotices = (show = notice) => {
    let asked = checkRequest.get()?.id;
    let answered = checkResult.get()?.at;
    return records.listen(() => {
        const request = checkRequest.get();
        const result = checkResult.get();
        const hiding = hider.get().enabled;
        const fresh = (at: number) => !!room.get() && gameNow() - at < NEWS_MS;

        if (request && request.id !== asked && hiding && fresh(request.at)) {
            show(
                `check-${request.id}`,
                "The seekers ask you to check all answers",
            );
        }
        if (result && result.at !== answered && !hiding && fresh(result.at)) {
            const total = checkable(questions.get(), replies.get()).length;
            show(`checked-${result.at}`, checkSummary(result, total));
        }
        asked = request?.id;
        answered = result?.at;
    });
};

if (typeof document !== "undefined") startCheckNotices();
