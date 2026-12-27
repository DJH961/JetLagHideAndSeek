/**
 * Keeps the records of `model.ts`: in the room while there is one, otherwise on
 * this phone. Also does what is due at a certain time, such as showing an
 * answer that was held back until the deadline.
 */
import { persistentAtom } from "@nanostores/persistent";
import { atom, computed, onMount } from "nanostores";

import { questions, updateQuestionData } from "@/lib/context";
import { gameSize } from "@/lib/edition";
import { hider } from "@/lib/hider";
import { commitPinMove } from "@/lib/pinMove";
import { gameEvent, roundCount } from "@/lib/share/gameEvents";
import { stageOf } from "@/lib/share/gameRoom";
import {
    publishRecords,
    room,
    roomStarted,
    roomStatus,
    submitQuestion,
} from "@/lib/share/roomSession";
import { questionTitle } from "@/lib/share/send";

import {
    type Ask,
    blockedBy,
    deadlineOf,
    DEFAULT_RULES,
    type GameClock,
    type Hold,
    type HouseRules,
    isVetoed,
    type Outcome,
    type Penalty,
    type Queue,
    type Reply,
    type Result,
    timesAsked,
} from "./model";
import { answerMinutes, subjectOf } from "./rules";

type Records = Record<string, unknown>;

const PREFIX = /^q:(game|hold|queue|rules|ask-|reply-|penalty-|result-|check)/;

const local = persistentAtom<Records>(
    "gameRecords",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

/** Server milliseconds; the phone's own clock outside of a room. */
export const gameNow = () =>
    Date.now() + (room.get()?.state.clockOffset ?? 0);

let last: { text: string; value: Records } = { text: "{}", value: {} };
/** All records of the game. The room changes with every sync, these rarely. */
export const records = computed([room, local], (session, own): Records => {
    const value = session
        ? Object.fromEntries(
              Object.entries(session.state.records)
                  .filter(([k, r]) => PREFIX.test(k) && r.value !== null)
                  .map(([k, r]) => [k, r.value]),
          )
        : own;
    const text = JSON.stringify(value);
    if (text !== last.text) last = { text, value };
    return last.value;
});

/** Changes records; null removes one. */
export const writeRecords = (changes: Records, options?: { soon?: boolean }) => {
    // Through JSON, as the others get it
    const plain = JSON.parse(JSON.stringify(changes)) as Records;
    if (room.get()) {
        publishRecords(plain, options);
        return;
    }
    const next = { ...local.get(), ...plain };
    for (const key of Object.keys(plain)) {
        if (plain[key] === null) delete next[key];
    }
    local.set(next);
};

const single = <T>(key: string, fallback: T) =>
    computed(records, (all) => (all[key] as T | undefined) ?? fallback);

const list = <T extends { at: number }>(prefix: string) =>
    computed(records, (all) =>
        Object.keys(all)
            .filter((key) => key.startsWith(prefix))
            .map((key) => all[key] as T)
            .sort((a, b) => a.at - b.at),
    );

export const gameClock = single<GameClock | null>("q:game", null);
export const hold = single<Hold | null>("q:hold", null);
/** For seekers only. Hiders must not be shown what is planned. */
export const queue = single<Queue | null>("q:queue", null);
export const houseRules = single<HouseRules>("q:rules", DEFAULT_RULES);
export const penalties = list<Penalty>("q:penalty-");
export const results = list<Result>("q:result-");
const photoAsks = list<Ask>("q:ask-");
const allReplies = list<Reply>("q:reply-");
/** Clocks of phones differ a little. */
const SLACK_MS = 3000;
/** Without those from before a question was taken back and asked again. */
const sentReplies = computed([questions, allReplies], (all, sent) =>
    sent.filter((r) => {
        const question = all.find((q) => q.key === r.key);
        const at = (question?.data as { submittedAt?: number } | undefined)
            ?.submittedAt;
        return !at || r.at > at - SLACK_MS;
    }),
);
/** Questions closed without an answer, such as by a veto. */
export const closedKeys = computed(
    sentReplies,
    (sent) =>
        new Set(sent.filter((r) => r.outcome !== "answered").map((r) => r.key)),
);

/** Whether hiders and seekers use the same length of game. */
export const sizeNow = computed(
    [gameClock, gameSize],
    (clock, size) => clock?.size ?? size,
);

/** Replies, also for questions whose answer the seekers entered themselves. */
export const replies = computed([questions, sentReplies], (all, sent) => {
    const known = new Set(sent.map((r) => r.key));
    const entered = all
        .filter((q) => stageOf(q) === "answered" && !known.has(q.key))
        .map((q): Reply => {
            const at = (q.data as { submittedAt?: number }).submittedAt ?? 0;
            return { key: q.key, outcome: "answered", at, revealAt: at };
        });
    return [...entered, ...sent];
});

/** Everything asked in this round, oldest first. Drafts are not. */
export const asks = computed(
    [questions, photoAsks, replies, sizeNow],
    (all, photos, answers, size): Ask[] => {
        const found = [
            ...all
                .filter((q) => stageOf(q) !== "draft")
                .map((q) => ({
                    key: q.key,
                    type: q.id,
                    subject: subjectOf(q),
                    label: questionTitle(q),
                    at: (q.data as { submittedAt?: number }).submittedAt ?? 0,
                    minutes: answerMinutes(q.id, size),
                })),
            ...photos,
        ].sort((a, b) => a.at - b.at);
        const before: Ask[] = [];
        for (const ask of found) {
            const cost = timesAsked(ask.subject, before, answers) + 1;
            before.push({ ...ask, cost });
        }
        return before;
    },
);

/** What the seekers want to ask cannot be asked now; null when it can. */
export const blockedNow = (now = gameNow()) =>
    blockedBy(
        {
            clock: gameClock.get(),
            asks: asks.get(),
            replies: replies.get(),
            hold: hold.get(),
        },
        now,
    );

/** Changes every second while shown somewhere. */
export const second = atom(0);
onMount(second, () => {
    second.set(gameNow());
    const timer = setInterval(() => second.set(gameNow()), 1000);
    return () => clearInterval(timer);
});

/* Asking */

export const isPhotoKey = (key: number) =>
    records.get()[`q:ask-${key}`] !== undefined;

const sendPhotoAsk = (
    key: number,
    { subject, label }: NonNullable<Queue["photo"]>,
) =>
    writeRecords(
        {
            [`q:ask-${key}`]: {
                key,
                type: "photo",
                subject,
                label,
                at: Math.round(gameNow()),
                minutes: answerMinutes("photo", sizeNow.get()),
                cost: 1,
            } satisfies Ask,
        },
        { soon: true },
    );

const askNow = ({ key, photo }: Queue) => {
    // A pin that was just moved counts where it is now
    commitPinMove();
    if (photo) {
        sendPhotoAsk(key, photo);
        return true;
    }
    return submitQuestion(key);
};

/**
 * Puts a question to the hiders, or keeps it for the moment it is allowed. One
 * can wait at a time; a new one takes its place.
 */
export const ask = (wanted: Queue): "asked" | "queued" | "failed" => {
    if (blockedNow()) {
        writeRecords({ "q:queue": wanted });
        return "queued";
    }
    return askNow(wanted) ? "asked" : "failed";
};

export const askPhoto = (subject: string, label: string) =>
    ask({ key: Math.random(), photo: { subject, label } });

export const unqueue = () => writeRecords({ "q:queue": null });

/** Takes a photo question back that has no reply yet. */
export const takeBackPhoto = (key: number) =>
    writeRecords({ [`q:ask-${key}`]: null }, { soon: true });

/* Replying */

export const askOf = (key: number) => asks.get().find((a) => a.key === key);
export const replyOf = (key: number) =>
    sentReplies.get().find((r) => r.key === key);
/** Whether a hider sent it, and not a seeker typed the answer in. */
export const isSentReply = (key: number) => replyOf(key) !== undefined;
/** Cards already drawn for a reply that was taken back to change it. */
const drawnBefore = new Map<number, { asked?: number; at: number }>();

/**
 * Tells the room how a question ended. With `hold` the seekers see it only at
 * the deadline: it is sent at once, so a lost connection can't make it late.
 */
export const reply = (
    key: number,
    outcome: Outcome,
    {
        atDeadline = false,
        ...rest
    }: { atDeadline?: boolean } & Pick<
        Reply,
        "patch" | "label" | "photos"
    > = {},
) => {
    const at = Math.round(gameNow());
    const asked = askOf(key);
    const deadline = asked ? deadlineOf(asked, gameClock.get()) : at;
    // While paused there is no deadline to wait for
    const wait = atDeadline && Number.isFinite(deadline) && deadline > at;
    const before = drawnBefore.get(key);
    const drawnAt =
        replyOf(key)?.drawnAt ??
        (before && before.asked === asked?.at ? before.at : undefined);
    writeRecords(
        {
            [`q:reply-${key}`]: {
                key,
                outcome,
                at,
                revealAt: wait ? Math.round(deadline) : at,
                ...rest,
                ...(drawnAt === undefined ? {} : { drawnAt }),
            } satisfies Reply,
        },
        { soon: true },
    );
};

export const withdrawReply = (key: number) => {
    const at = replyOf(key)?.drawnAt;
    if (at) drawnBefore.set(key, { asked: askOf(key)?.at, at });
    writeRecords({ [`q:reply-${key}`]: null }, { soon: true });
};

/**
 * Changes a reply the seekers have seen. It keeps its time, so that putting a
 * mistake right does not count as late.
 */
export const amendReply = (
    key: number,
    changes: Pick<Reply, "patch" | "label" | "reopened">,
) => {
    const old = replyOf(key);
    if (!old) return;
    writeRecords(
        { [`q:reply-${key}`]: { ...old, ...changes } },
        { soon: true },
    );
};

export const confirmDrawn = (key: number) => {
    const old = replyOf(key);
    if (!old) return;
    writeRecords({
        [`q:reply-${key}`]: { ...old, drawnAt: Math.round(gameNow()) },
    });
};

/* What is due */

let timer: ReturnType<typeof setTimeout> | undefined;
let working = false;
/** Since when this phone is awake; what it knew before may be outdated. */
let awakeSince = 0;
const FRESH_MS = 15_000;

/** Whether the room was heard since waking up, or can't be reached. */
const isInformed = () => {
    if (!room.get()) return true;
    const { state, lastSyncAt } = roomStatus.get();
    return state === "offline" || (lastSyncAt ?? 0) > awakeSince;
};

/** Asking twice would wipe an answer, so this needs the latest news. */
const isUpToDate = () => {
    if (!room.get()) return true;
    const { state, lastSyncAt } = roomStatus.get();
    return (
        state !== "offline" &&
        (lastSyncAt ?? 0) > Math.max(awakeSince, Date.now() - FRESH_MS)
    );
};

const subjectOfQueue = ({ key, photo }: Queue) => {
    if (photo) return photo.subject;
    const question = questions.get().find((q) => q.key === key);
    return question ? subjectOf(question) : null;
};

/** Shows held back answers and asks the waiting question once allowed. */
const settle = () => {
    if (working || !isInformed()) return;
    working = true;
    try {
        const now = gameNow();
        const seeking = !hider.get().enabled;
        for (const { key, revealAt, patch, outcome } of sentReplies.get()) {
            if (outcome !== "answered" || !patch || revealAt > now) continue;
            const question = questions.get().find((q) => q.key === key);
            if (!question || stageOf(question) !== "submitted") continue;
            updateQuestionData(key, { ...patch, answered: true });
            if (seeking) gameEvent.set({ type: "answered", key });
        }
        const next = queue.get();
        if (next && seeking && !blockedNow(now) && isUpToDate()) {
            writeRecords({ "q:queue": null });
            const subject = subjectOfQueue(next);
            const vetoed =
                subject !== null &&
                isVetoed(
                    subject,
                    asks.get(),
                    replies.get(),
                    houseRules.get(),
                );
            if (!vetoed) askNow(next);
        }
    } finally {
        working = false;
    }
    plan();
};

/** Wakes up for the next moment something becomes due. */
const plan = () => {
    clearTimeout(timer);
    const now = gameNow();
    const blocked = queue.get() ? blockedNow(now) : null;
    const due = [
        ...sentReplies.get().map((r) => r.revealAt),
        ...(blocked && "until" in blocked && blocked.until !== null
            ? [blocked.until]
            : []),
    ].filter((at) => at > now && Number.isFinite(at));
    if (due.length === 0) return;
    // Timers sleep with the phone, so look again now and then
    timer = setTimeout(settle, Math.min(Math.min(...due) - now + 20, 30_000));
};

/** Photo questions have no question on the map which could announce them. */
const announcePhotos = () => {
    let seen = new Set(photoAsks.get().map((a) => a.key));
    let answered = new Set<number>();
    const shown = (now: number) =>
        sentReplies
            .get()
            .filter((r) => seen.has(r.key) && r.revealAt <= now)
            .map((r) => r.key);
    answered = new Set(shown(gameNow()));
    return () => {
        const hiding = hider.get().enabled;
        const before = seen;
        seen = new Set(photoAsks.get().map((a) => a.key));
        for (const key of seen) {
            if (!before.has(key) && hiding) {
                gameEvent.set({ type: "submitted", key });
            }
        }
        for (const key of shown(gameNow())) {
            if (answered.has(key)) continue;
            answered.add(key);
            if (!hiding) gameEvent.set({ type: "answered", key });
        }
    };
};

/** Starts once in the browser; returns how to stop it. */
export const startLedger = () => {
    awakeSince = Date.now();
    const announce = announcePhotos();
    const run = () => {
        settle();
        announce();
    };
    const wake = () => {
        if (document.visibilityState !== "visible") return;
        awakeSince = Date.now();
        run();
    };
    const stops = [
        records.listen(run),
        roomStatus.listen(({ state }) => {
            if (state !== "syncing") run();
        }),
        roomStarted.listen(() => {
            // The clock and results from before go along
            const own = local.get();
            if (Object.keys(own).length === 0) return;
            writeRecords(own);
            local.set({});
        }),
        questions.listen(run),
        hider.listen(run),
        roundCount.listen(() => {
            // In a room the new round has cleared them already
            local.set(
                Object.fromEntries(
                    Object.entries(local.get()).filter(([key]) =>
                        /^q:(rules|result-)/.test(key),
                    ),
                ),
            );
        }),
    ];
    document.addEventListener("visibilitychange", wake);
    run();
    return () => {
        clearTimeout(timer);
        stops.forEach((stop) => stop());
        document.removeEventListener("visibilitychange", wake);
    };
};
