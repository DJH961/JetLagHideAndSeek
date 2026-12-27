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
    takeBackQuestion,
} from "@/lib/share/roomSession";
import { questionTitle } from "@/lib/share/send";

import { bannedBy, rolledReplies, toldProphecies } from "./curseEffects";
import { DRAW_MS, randomSeed } from "./drawPick";
import {
    type Agreement,
    type Ask,
    blockedBy,
    type Curse,
    type CurseDeck,
    type CurseNext,
    deadlineOf,
    DEFAULT_RULES,
    type DrawMark,
    endOf,
    factorOf,
    type GameClock,
    type Hold,
    type HouseRules,
    isActive,
    isBeforeRound,
    isVetoed,
    minutesAt,
    type Outcome,
    type Penalty,
    type Queue,
    type Reply,
    type Request,
    type Result,
    type Reveal,
    type RoundPlan,
    type Solo,
    timesAsked,
    type Travel,
    type Unasked,
    type Undone,
} from "./model";
import { answerMinutes, MINUTE, subjectOf } from "./rules";

type Records = Record<string, unknown>;

const PREFIX =
    /^q:(game|hold|queue|rules|ask-|reply-|penalty-|result-|request-|short-|size|undo-|unask-|draw|check|bonus|curse-|deck|plan|agree-|travel-|reveal-|cursenext|trap-|solo|ignored)/;

const local = persistentAtom<Records>(
    "gameRecords",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

/** Server milliseconds; the phone's own clock outside of a room. */
export const gameNow = () => Date.now() + (room.get()?.state.clockOffset ?? 0);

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
export const writeRecords = (
    changes: Records,
    options?: { soon?: boolean },
) => {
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
/** Every curse of the round, oldest first; also those which are over. */
export const curses = list<Curse>("q:curse-");
const oldHold = single<Hold | null>("q:hold", null);
/** The curse which keeps the seekers from asking for longest. */
export const hold = computed(
    [curses, oldHold, gameClock],
    (all, old, clock): Hold | null => {
        const end = (h: Hold) => h.until ?? Infinity;
        /** Later by the pauses; Infinity during one. */
        const held = (from: number, until: number | null) =>
            until === null ? null : endOf({ at: from, until }, clock?.pauses);
        const found = all
            .filter((c) => c.blocks && c.liftedAt === undefined)
            .map(
                (c): Hold => ({
                    from: c.at,
                    until: held(c.at, c.until),
                    label: c.name,
                }),
            )
            .concat(old ? [{ ...old, until: held(old.from, old.until) }] : []);
        const longest = found.reduce<Hold | null>(
            (a, b) => (a && end(a) >= end(b) ? a : b),
            null,
        );
        return found.length > 1
            ? { ...longest!, ends: found.map((h) => h.until) }
            : longest;
    },
);
/** Numbered curse cards of this group. */
export const curseDeck = single<CurseDeck | null>("q:deck", null);
/** Changes every second while shown somewhere. */
export const second = atom(0);
onMount(second, () => {
    second.set(gameNow());
    const timer = setInterval(() => second.set(gameNow()), 1000);
    return () => clearInterval(timer);
});

/** By how much the curses of now change the hiding zones and time bonuses. */
const curseFactor = (key: "zoneFactor" | "bonusFactor") =>
    computed([curses, second, gameClock], (all, _, clock) =>
        factorOf(
            all.filter((c) => isActive(c, gameNow(), clock?.pauses)),
            key,
        ),
    );
export const zoneFactor = curseFactor("zoneFactor");
export const bonusFactor = curseFactor("bonusFactor");
export const roundPlan = single<RoundPlan | null>("q:plan", null);
export const agreements = list<Agreement>("q:agree-");
/** Thermometers under way, by the key of their question. */
export const travels = list<Travel>("q:travel-");
export const reveals = list<Reveal>("q:reveal-");
/** For seekers only. Hiders must not be shown what is planned. */
export const queue = single<Queue | null>("q:queue", null);
export const houseRules = single<HouseRules>("q:rules", DEFAULT_RULES);
export const penalties = list<Penalty>("q:penalty-");
/** The side without a working phone; the other one plays for it. */
export const solo = single<Solo | null>("q:solo", null);
/** The curse which waits for an answer to be shown. */
export const curseNext = single<CurseNext | null>("q:cursenext", null);
/** In a room, house rules and stations only change by agreement in a game. */
export const isLocked = computed(
    [room, gameClock],
    (session, clock) => !!session && !!clock && clock.foundAt === null,
);
/** Bonus minutes typed after Found, for the round which began at `round`. */
export const bonusEntry = single<{
    round: number;
    minutes: number;
    /** Of the hiding time alone, without any other bonus. */
    percent?: number;
} | null>(
    "q:bonus",
    null,
);
export const results = list<Result>("q:result-");
/** Settled ones too. */
export const requests = list<Request>("q:request-");
/** Minutes less to answer, by question, for time the seekers lost. */
const shorter = computed(records, (all) =>
    Object.fromEntries(
        Object.keys(all)
            .filter((key) => key.startsWith("q:short-"))
            .map((key) => all[key] as { key: number; minutes: number })
            .map(({ key, minutes }) => [key, minutes]),
    ),
);
const photoAsks = list<Ask>("q:ask-");
const allReplies = list<Reply>("q:reply-");
export const undone = list<Undone>("q:undo-");
export const unasked = list<Unasked>("q:unask-");
/** Clocks of phones differ a little. */
const SLACK_MS = 3000;
/** Without those from before a question was taken back and asked again. */
export const sentReplies = computed(
    [questions, allReplies, undone, unasked],
    (all, sent, undos, unasks) =>
        sent.filter((r) => {
            // Taken back, also if another phone wrote it once more
            if (undos.some((u) => u.key === r.key && u.reply === r.at)) {
                return false;
            }
            const question = all.find((q) => q.key === r.key);
            const at = (question?.data as { submittedAt?: number } | undefined)
                ?.submittedAt;
            // Crossed with the seekers taking the question back
            if (!at && unasks.some((u) => u.key === r.key)) return false;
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

/** Minutes for drawn questions which only get what was left, by key. */
const restTimes = computed(records, (all) =>
    Object.entries(all)
        .filter(([name]) => name.startsWith("q:draw-"))
        .map(
            ([, value]) =>
                value as {
                    from: number;
                    reply: number;
                    key: number;
                    rest?: number;
                },
        )
        .filter((draw) => draw.rest !== undefined),
);

/** Everything asked in this round, oldest first. Drafts are not. */
export const asks = computed(
    [questions, photoAsks, replies, sizeNow, shorter, houseRules, restTimes],
    (all, photos, answers, size, less, rules, rests): Ask[] => {
        const found = [
            ...all
                .filter((q) => stageOf(q) !== "draft")
                .map((q) => ({
                    key: q.key,
                    type: q.id,
                    subject: subjectOf(q),
                    label: questionTitle(q),
                    at: (q.data as { submittedAt?: number }).submittedAt ?? 0,
                    minutes: answerMinutes(q.id, size, {
                        minutes: minutesAt(
                            rules,
                            (q.data as { submittedAt?: number }).submittedAt ??
                                0,
                        ),
                    }),
                })),
            ...photos,
        ].sort((a, b) => a.at - b.at);
        const before: Ask[] = [];
        for (const ask of found) {
            const cost = timesAsked(ask.subject, before, answers) + 1;
            const rest = rests.find(
                (draw) =>
                    draw.key === ask.key &&
                    answers.some(
                        (r) => r.key === draw.from && r.at === draw.reply,
                    ),
            )?.rest;
            const full = rest === undefined ? ask.minutes : rest / MINUTE;
            const minutes = Math.max(1, full - (less[ask.key] ?? 0));
            before.push({ ...ask, minutes, cost });
        }
        return before;
    },
);

/**
 * The randomize whose new question is not asked yet, and that question's key
 * once drawn. Nothing else goes out before it.
 */
const pendingDraw = () => {
    const all = records.get();
    for (const sent of sentReplies.get()) {
        if (sent.outcome !== "randomize") continue;
        const ask = askOf(sent.key);
        if (!ask || isBeforeRound(ask, gameClock.get())) continue;
        const mark = all[`q:drawdone-${sent.key}`] as DrawMark | undefined;
        if (mark?.reply !== sent.at) {
            const draw = Object.entries(all).find(([name]) =>
                name.startsWith(`q:draw-${sent.key}_`),
            )?.[1] as { key: number } | undefined;
            return { from: sent.key, key: draw?.key };
        }
        const made = questions.get().find((q) => q.key === mark.key);
        if (mark.draft && made && stageOf(made) === "draft") {
            return { from: sent.key, key: mark.key };
        }
    }
    return null;
};

/**
 * What the seekers want to ask cannot be asked now; null when it can. `key` is
 * of the question in mind: a drawn one does not wait for itself.
 */
export const blockedNow = (now = gameNow(), key?: number) => {
    const blocked = blockedBy(
        {
            clock: gameClock.get(),
            asks: asks.get(),
            replies: replies.get(),
            hold: hold.get(),
        },
        now,
    );
    if (blocked) return blocked;
    const drawing = pendingDraw();
    return drawing && !(key !== undefined && drawing.key === key)
        ? { why: "waiting" as const, key: drawing.from }
        : null;
};

/* Asking */

export const isPhotoKey = (key: number) =>
    records.get()[`q:ask-${key}`] !== undefined;

export const sendPhotoAsk = (
    key: number,
    { subject, label }: NonNullable<Queue["photo"]>,
    at = Math.round(gameNow()),
) =>
    writeRecords(
        {
            [`q:ask-${key}`]: {
                key,
                type: "photo",
                subject,
                label,
                at,
                minutes: answerMinutes(
                    "photo",
                    sizeNow.get(),
                    houseRules.get(),
                ),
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
    if (blockedNow(gameNow(), wanted.key)) {
        writeRecords({ "q:queue": wanted });
        return "queued";
    }
    return askNow(wanted) ? "asked" : "failed";
};

export const askPhoto = (subject: string, label: string) =>
    ask({ key: Math.random(), photo: { subject, label } });

export const unqueue = () => writeRecords({ "q:queue": null });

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
        "patch" | "label" | "photos" | "reward" | "proof"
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
        (before && before.asked === asked?.at ? before.at : undefined) ??
        undone.get().find((u) => u.key === key && u.asked === asked?.at)
            ?.drawnAt;
    writeRecords(
        {
            [`q:reply-${key}`]: {
                key,
                outcome,
                at,
                revealAt: wait ? Math.round(deadline) : at,
                ...rest,
                ...(outcome === "randomize" && { seed: randomSeed() }),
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
    changes: Pick<Reply, "patch" | "label">,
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

/** Takes the questions off the map which both sides agreed to delete. */
const removeAgreed = () => {
    for (const r of requests.get()) {
        if (r.type !== "delete" || r.state !== "agreed" || !r.back) continue;
        // Asked again since then, it is another matter
        const asked = askOf(r.key);
        if (asked && asked.at <= r.at) takeBackQuestion(r.key);
    }
    const gone = new Set(
        requests
            .get()
            .flatMap((r) =>
                r.type === "delete" && r.state === "agreed" && !r.back
                    ? [r.key]
                    : [],
            ),
    );
    const left = questions.get().filter((q) => !gone.has(q.key));
    if (left.length === questions.get().length) return;
    for (const key of gone) {
        if (replyOf(key)) writeRecords({ [`q:reply-${key}`]: null });
    }
    questions.set(left);
};

/** How long an answer which crossed with its undo is still taken off. */
const CROSSED_MS = 10 * 60_000;

/**
 * An undo wins over what crossed it on the way, such as an answer put on the
 * question by a phone which had not heard of it yet.
 */
const enforceUndos = (now: number, seeking: boolean) => {
    const find = (key: number) => {
        const question = questions.get().find((q) => q.key === key);
        const at = (question?.data as { submittedAt?: number } | undefined)
            ?.submittedAt;
        return { question, at };
    };
    for (const u of undone.get()) {
        const { question, at } = find(u.key);
        if (!question || at !== u.asked || now - u.at > CROSSED_MS) continue;
        if (stageOf(question) === "answered" && !replyOf(u.key)) {
            updateQuestionData(u.key, { answered: false });
        }
    }
    if (!seeking) return;
    for (const u of unasked.get()) {
        const { question, at } = find(u.key);
        if (question && at === u.asked) {
            updateQuestionData(u.key, { answered: false });
            takeBackQuestion(u.key);
        }
        if (!find(u.key).at && records.get()[`q:reply-${u.key}`]) {
            writeRecords({ [`q:reply-${u.key}`]: null });
        }
    }
};

/** What else is due, for seekers who know the latest news. */
export const dueHooks: ((now: number) => void)[] = [];

/** Shows held back answers and asks the waiting question once allowed. */
const settle = () => {
    if (working || !isInformed()) return;
    working = true;
    try {
        const now = gameNow();
        const seeking = !hider.get().enabled;
        enforceUndos(now, seeking);
        for (const { key, revealAt, patch, outcome } of sentReplies.get()) {
            if (outcome !== "answered" || !patch || revealAt > now) continue;
            const question = questions.get().find((q) => q.key === key);
            if (!question || stageOf(question) !== "submitted") continue;
            updateQuestionData(key, { ...patch, answered: true });
            if (seeking) gameEvent.set({ type: "answered", key });
        }
        if (!seeking) {
            const rolled = { ...rolledReplies(), ...toldProphecies() };
            if (Object.keys(rolled).length) {
                writeRecords(rolled, { soon: true });
            }
        }
        if (seeking) removeAgreed();
        // A drawn question goes before the waiting one
        if (seeking && isUpToDate() && gameClock.get()?.foundAt == null) {
            dueHooks.forEach((hook) => hook(now));
        }
        const next = queue.get();
        if (next && seeking && !blockedNow(now, next.key) && isUpToDate()) {
            writeRecords({ "q:queue": null });
            const subject = subjectOfQueue(next);
            const vetoed =
                subject !== null &&
                (!!bannedBy(subject) ||
                    isVetoed(
                        subject,
                        asks.get(),
                        replies.get(),
                        houseRules.get(),
                    ));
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
    const blocked = queue.get() ? blockedNow(now, queue.get()!.key) : null;
    const due = [
        ...sentReplies.get().map((r) => r.revealAt),
        ...Object.entries(records.get())
            .filter(([key]) => key.startsWith("q:draw-"))
            .map(([, draw]) => (draw as { at: number }).at + DRAW_MS),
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
    let queued = false;
    const run = () => {
        announce();
        if (queued) return;
        queued = true;
        // Not in the middle of a sync: the rest of it would undo the changes
        queueMicrotask(() => {
            queued = false;
            settle();
        });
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
                        /^q:(rules|result-|size|plan|deck)/.test(key),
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
