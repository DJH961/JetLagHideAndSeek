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
import { players, stageOf } from "@/lib/share/gameRoom";
import {
    type GotMark,
    gotName,
    SENT,
    type Sent,
    type SentMark,
    sentName,
    startOf,
} from "@/lib/share/handshake";
import {
    markSending,
    publishRecords,
    room,
    roomStarted,
    roomStatus,
    submitQuestion,
    takeBackQuestion,
} from "@/lib/share/roomSession";
import { questionTitle } from "@/lib/share/send";
import { weatherField } from "@/lib/weather";

import { isOut } from "./catalog";
import { crowdedOut } from "./crossing";
import { bannedBy, rolledReplies, toldProphecies } from "./curseEffects";
import { drawTime, randomSeed } from "./drawPick";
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
    hidingTime,
    type Hold,
    type HouseRules,
    isActive,
    isBeforeRound,
    isPaused,
    type Kept,
    minutesAt,
    type Moved,
    type Outcome,
    pauseAt,
    type Penalty,
    phaseOf,
    type Queue,
    type Reply,
    type Request,
    type RestCut,
    type Result,
    type Resumed,
    type Reveal,
    type RoundPlan,
    type Solo,
    timesAsked,
    type Travel,
    type Unasked,
    type Undone,
} from "./model";
import { type PinOff, pinOffNow } from "./pinCheck";
import { withRests } from "./rests";
import { answerMinutes, MINUTE, readRulesFrom, subjectOf } from "./rules";

type Records = Record<string, unknown>;

const PREFIX =
    /^q:(game|hold|queue|wait-|pdraft-|rules|ask-|reply-|penalty-|result-|request-|short-|size|undo-|unask-|draw|check|bonus|curse-|deck|dealer|plan|agree-|travel-|reveal-|cursenext|trap-|solo|entered-|ignored|cut-|over|place-|moved-|kept-|flag-|resume-|sent-|got-|off-)/;

const local = persistentAtom<Records>(
    "gameRecords",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

/** Server milliseconds; the phone's own clock outside of a room. */
export const gameNow = () => Date.now() + (room.get()?.state.clockOffset ?? 0);

/** What the seekers plan to ask; the phone of a hider shows nothing of it. */
const PLANS = /^q:(queue$|wait-|pdraft-)/;

let last: { text: string; value: Records } = { text: "{}", value: {} };
/** All records of the game. The room changes with every sync, these rarely. */
export const records = computed(
    [room, local, hider],
    (session, own, { enabled }): Records => {
        const value = session
            ? Object.fromEntries(
                  Object.entries(session.state.records)
                      .filter(
                          ([k, r]) =>
                              PREFIX.test(k) &&
                              r.value !== null &&
                              !(enabled && PLANS.test(k)),
                      )
                      .map(([k, r]) => [k, r.value]),
              )
            : own;
        const text = JSON.stringify(value);
        if (text !== last.text) last = { text, value };
        return last.value;
    },
);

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

export const houseRules = single<HouseRules>("q:rules", DEFAULT_RULES);
/** Planned rests which were left out or ended early. */
const restCuts = list<RestCut>("q:cut-");
/** Somebody ended the whole game, after its last round. */
export const gameOver = single<{ by: string; at: number } | null>(
    "q:over",
    null,
);
const resumes = list<Resumed>("q:resume-");
/** With the planned rests and `resumed`; write `clockToKeep` of it. */
export const gameClock = computed(
    [single<GameClock | null>("q:game", null), houseRules, restCuts, resumes],
    (clock, rules, cuts, resumed) =>
        withRests(
            clock && resumed.length ? { ...clock, resumed } : clock,
            rules,
            cuts,
        ),
);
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
    /** Worked out from the cards in the app, not typed. */
    hand?: boolean;
} | null>("q:bonus", null);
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
/** Every record of the room, those which are not of the game included. */
const roomValues = (session: NonNullable<ReturnType<typeof room.get>>) =>
    Object.fromEntries(
        Object.entries(session.state.records).map(([k, r]) => [k, r.value]),
    );
/** What was asked at the catch, see `keepsakes.ts`. */
export const keeps = list<Kept>("q:kept-");
/** Times the hiders moved to another zone, see `move.ts`. */
export const moves = list<Moved>("q:moved-");
/** What a curse gives away: on the map like an answer, but never asked. */
export const isOfCurse = (q: { data: unknown }) =>
    (q.data as { curse?: string }).curse !== undefined;
const allPhotoAsks = list<Ask>("q:ask-");
let shownPhotos: Ask[] = [];
/** A hider is not told of one which must wait for another, see `crossing.ts`. */
const photoAsks = computed(
    [allPhotoAsks, room, hider],
    (all, session, { enabled }): Ask[] => {
        if (!session || !enabled || all.length === 0) return all;
        const crowd = crowdedOut(roomValues(session), gameNow());
        const next = all.filter((a) => !crowd.has(a.key));
        if (next.length === all.length) return all;
        const same =
            next.length === shownPhotos.length &&
            next.every((a, i) => a === shownPhotos[i]);
        if (!same) shownPhotos = next;
        return shownPhotos;
    },
);
const hiderReplies = list<Reply>("q:reply-");
const enteredReplies = list<Reply>("q:entered-");
/**
 * What the seekers entered counts until `settle` has put the hiders' own reply
 * in its place, which it does once that may be seen.
 */
const allReplies = computed([hiderReplies, enteredReplies], (sent, entered) => {
    const open = new Set(
        entered
            .filter((e) => {
                const own = sent.find((r) => r.key === e.key);
                return !own || own.revealAt > e.revealAt;
            })
            .map((e) => e.key),
    );
    return [
        ...sent.filter((r) => !open.has(r.key)),
        ...entered.filter((e) => open.has(e.key)),
    ].sort((a, b) => a.at - b.at);
});
export const undone = list<Undone>("q:undo-");
/** `first`: it was asked at the same time as that one, which stayed. */
const allUnasked = list<Unasked & { first?: number }>("q:unask-");
/** Hiders are not told of a question which they were not shown. */
export const unasked = computed(
    [allUnasked, hider],
    (all, { enabled }): Unasked[] =>
        enabled ? all.filter((u) => u.first === undefined) : all,
);
/** Clocks of phones differ a little. */
const SLACK_MS = 3000;
/** Without those from before a question was taken back and asked again. */
export const sentReplies = computed(
    [questions, allReplies, undone, allUnasked],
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
readRulesFrom(() => ({ size: sizeNow.get(), rules: houseRules.get() }));

/** Replies, also for questions whose answer the seekers entered themselves. */
export const replies = computed([questions, sentReplies], (all, sent) => {
    const known = new Set(sent.map((r) => r.key));
    const entered = all
        .filter(
            (q) =>
                stageOf(q) === "answered" && !known.has(q.key) && !isOfCurse(q),
        )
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

/** Marks of what has not left this phone yet, by name. */
const unsent = computed(room, (session) =>
    Object.entries(session?.state.records ?? {})
        .filter(([name, r]) => name.startsWith(SENT) && r.pending)
        .map(([name]) => name)
        .join(" "),
);

/** When it was sent for good, for what was asked or replied at `of`. */
const starts = computed(
    [records, unsent],
    (all, waits) => (what: Sent, key: number, of: number) =>
        startOf(
            of,
            all[sentName(what, key)] as SentMark | undefined,
            all[gotName(what, key)] as GotMark | undefined,
            waits.split(" ").includes(sentName(what, key)),
        ),
);

/** From when on the seconds to take a reply back count. */
export const replyStart = (told: Reply) =>
    starts.get()("reply", told.key, told.at);

/** Everything asked in this round, oldest first. Drafts are not. */
export const asks = computed(
    [
        questions,
        photoAsks,
        replies,
        sizeNow,
        shorter,
        houseRules,
        restTimes,
        starts,
    ],
    (all, photos, answers, size, less, rules, rests, startAt): Ask[] => {
        const found = [
            ...all
                .filter((q) => stageOf(q) !== "draft" && !isOfCurse(q))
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
            const cost = rules.xOnce
                ? 1
                : timesAsked(ask.subject, before, answers) + 1;
            const rest = rests.find(
                (draw) =>
                    draw.key === ask.key &&
                    answers.some(
                        (r) => r.key === draw.from && r.at === draw.reply,
                    ),
            )?.rest;
            const full = rest === undefined ? ask.minutes : rest / MINUTE;
            const minutes = rules.noTimer
                ? Infinity
                : Math.max(1, full - (less[ask.key] ?? 0));
            const start = startAt("ask", ask.key, ask.at);
            before.push({
                ...ask,
                minutes,
                cost,
                ...(start !== ask.at && { start }),
            });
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

/* The waiting list */

/** Record `q:wait-<key>`: one more question for as soon as it is allowed. */
export interface Waiting extends Queue {
    /** Name of the seeker who wants to ask it. */
    by: string;
    at: number;
    /** Lowest first; anything between two others puts it there. */
    order: number;
    /** It was asked already, but at the same time as this one, which stayed. */
    first?: number;
}

/** From app versions with room for one question; it goes first. */
const OLD_QUEUE = "q:queue";
const OLD_ORDER = -1e6;

/**
 * What the seekers want to ask, the next one first. For seekers only: hiders
 * must not be shown what is planned, and get an empty list.
 */
export const waiting = computed(
    [records, questions, hider, sentReplies, gameClock],
    (all, map, { enabled }): Waiting[] => {
        if (enabled) return [];
        const found = Object.keys(all)
            .filter((name) => name.startsWith("q:wait-"))
            .map((name) => all[name] as Waiting);
        const old = all[OLD_QUEUE] as Queue | undefined;
        if (old && !found.some((w) => w.key === old.key)) {
            found.push({ by: "", at: 0, order: OLD_ORDER, ...old });
        }
        const drawn = pendingDraw()?.key;
        return found
            .filter(({ key, photo }) => {
                if (photo) return all[`q:ask-${key}`] === undefined;
                const question = map.find((q) => q.key === key);
                return !!question && stageOf(question) === "draft";
            })
            .sort(
                (a, b) =>
                    // Nothing goes out before the one drawn at random
                    Number(b.key === drawn) - Number(a.key === drawn) ||
                    a.order - b.order ||
                    a.at - b.at ||
                    a.key - b.key,
            );
    },
);
/** The first of them. */
export const queue = computed(waiting, (list): Waiting | null => {
    return list[0] ?? null;
});

/** Puts a question at the end, or leaves it where it waits already. */
export const addWaiting = ({ key, photo }: Queue) => {
    const list = waiting.get();
    if (list.some((w) => w.key === key)) return;
    writeRecords({
        [`q:wait-${key}`]: {
            key,
            ...(photo && {
                photo: { subject: photo.subject, label: photo.label },
            }),
            by: room.get()?.name ?? "",
            at: Math.round(gameNow()),
            order: Math.max(0, ...list.map((w) => w.order + 1)),
        } satisfies Waiting,
    });
};

/** Takes a question off the list; without a key, the first one. */
export const unqueue = (key?: unknown) => {
    const all = records.get();
    const gone = typeof key === "number" ? key : queue.get()?.key;
    const changes: Records = {};
    if (all[`q:wait-${gone}`]) changes[`q:wait-${gone}`] = null;
    if ((all[OLD_QUEUE] as Queue | undefined)?.key === gone) {
        changes[OLD_QUEUE] = null;
    }
    // One of an older version has no draft of its own to go back to
    const draft = photoDrafts.get().find((d) => d.key === gone);
    if (draft && !all[draftName(draft.key)]) {
        changes[draftName(draft.key)] = draft;
    }
    if (Object.keys(changes).length) writeRecords(changes);
};

/* Photo questions which are not asked yet */

/**
 * Record `q:pdraft-<key>`: a photo question the seekers keep ready. Shared among
 * them like a draft on the map, and like the waiting list not shown to hiders.
 */
export interface PhotoDraft extends Required<Queue> {
    /** Name of the seeker who made it; empty once it was taken back. */
    by: string;
    at: number;
    /** How many questions were on the map before it; without it, the last. */
    place?: number;
}

const draftName = (key: number) => `q:pdraft-${key}`;

/** The one which waits in line is a draft still, whichever version put it there. */
export const photoDrafts = computed(
    [records, list<PhotoDraft>("q:pdraft-"), waiting],
    (all, own, queued): PhotoDraft[] => [
        ...own.filter((d) => all[`q:ask-${d.key}`] === undefined),
        ...queued.flatMap(({ key, photo, by, at }) =>
            photo && !all[draftName(key)] ? [{ key, photo, by, at }] : [],
        ),
    ],
);

/** Keeps a photo question ready, and returns its key; each only once. */
export const draftPhoto = (photo: PhotoDraft["photo"]) => {
    const known = photoDrafts
        .get()
        .find((d) => d.photo.subject === photo.subject);
    if (known) return known.key;
    const key = Math.random();
    putPhotoDraft({
        key,
        photo,
        by: room.get()?.name ?? "",
        at: Math.round(gameNow()),
        place: questions.get().filter((q) => !isOfCurse(q)).length,
    });
    return key;
};

export const putPhotoDraft = (draft: PhotoDraft) =>
    writeRecords({ [draftName(draft.key)]: draft }, { soon: true });

export const dropPhotoDraft = (key: number) => {
    const all = records.get();
    const changes: Records = { [draftName(key)]: null };
    if (all[`q:wait-${key}`]) changes[`q:wait-${key}`] = null;
    if (oldKey() === key) changes[OLD_QUEUE] = null;
    writeRecords(changes, { soon: true });
};

/** A photo question asked again needs a new key; every phone finds the same. */
export const nextPhotoKey = (key: number) => (key + 0.38196601) % 1;

/** The records which make a photo question that was asked a draft again. */
export const photoAsDraft = (key: number): Records => {
    const asked = isPhotoKey(key) ? askOf(key) : undefined;
    if (!asked) return {};
    const again = nextPhotoKey(key);
    const { subject, label } = asked;
    return {
        [draftName(again)]: {
            key: again,
            photo: { subject, label },
            by: "",
            at: Math.round(gameNow()),
        } satisfies PhotoDraft,
    };
};

/** Moves a question one place up (-1) or down (1). */
export const moveWaiting = (key: number, by: -1 | 1) => {
    // Nobody plans in a rest
    if (pauseAt(gameClock.get(), gameNow())?.kind === "rest") return;
    const list = waiting.get();
    const from = list.findIndex((w) => w.key === key);
    const to = from + by;
    if (from < 0 || to < 0 || to >= list.length) return;
    const next = [...list];
    next.splice(to, 0, ...next.splice(from, 1));
    const low = next[to - 1]?.order ?? next[to + 1].order - 2;
    const high = next[to + 1]?.order ?? next[to - 1].order + 2;
    const order = (low + high) / 2;
    // Only its own record where possible, so that two can sort at once
    const changed =
        order > low && order < high
            ? [{ ...next[to], order }]
            : next.map((w, i) => ({ ...w, order: i }));
    writeRecords({
        ...Object.fromEntries(changed.map((w) => [`q:wait-${w.key}`, w])),
        ...(changed.some((w) => w.key === oldKey()) && { [OLD_QUEUE]: null }),
    });
};
const oldKey = () => (records.get()[OLD_QUEUE] as Queue | undefined)?.key;

/** Takes off what has been asked or deleted in the meantime. */
const tidyWaiting = () => {
    const known = new Set(waiting.get().map((w) => w.key));
    for (const [name, value] of Object.entries(records.get())) {
        if (!name.startsWith("q:wait-") && name !== OLD_QUEUE) continue;
        const { key } = value as Queue;
        // One this phone can't read is for the others to ask
        const isUnreadable =
            !questions.get().some((q) => q.key === key) &&
            !!room.get()?.state.records[`q:${key}`]?.value;
        if (!known.has(key) && !isUnreadable) writeRecords({ [name]: null });
    }
};

/* The minute between questions from the queue */

/** How long the hiders have to play a curse before the next queued one. */
export const QUEUE_GAP_MS = MINUTE;

/**
 * Until when the waiting question is held, as the one just answered came out
 * of the queue too (`q:queued-<key>`); null when it is not held.
 */
export const queueWaitsUntil = (now = gameNow()) => {
    if (!queue.get() || houseRules.get().queueGap === false) return null;
    let last: { ask: Ask; at: number } | null = null;
    for (const { key, revealAt } of replies.get()) {
        const asked = askOf(key);
        if (!asked || isBeforeRound(asked, gameClock.get())) continue;
        if (revealAt > now || (last && revealAt <= last.at)) continue;
        last = { ask: asked, at: revealAt };
    }
    if (!last) return null;
    const mark = records.get()[`q:queued-${last.ask.key}`] as
        | { at: number }
        | undefined;
    // Asked again by hand since then, it is not from the queue
    if (mark?.at !== last.ask.at) return null;
    const until = last.at + QUEUE_GAP_MS;
    return until > now ? until : null;
};

const isDrawn = (key: number) => pendingDraw()?.key === key;

/* Curses */

/**
 * Writes a curse as played at `at`. Every phone which does this for the same
 * curse writes the same, so that it counts once.
 */
export const putCurse = (
    curse: CurseNext["curse"],
    minutes: number | null,
    at: number,
) => {
    writeRecords(
        {
            [`q:curse-${curse.id}`]: {
                ...curse,
                at,
                until: minutes === null ? null : at + minutes * MINUTE,
            } satisfies Curse,
        },
        { soon: true },
    );
    if (curse.card === "seventh-seal") seal(curse.id, curse.name, at);
};

/** The time hidden so far counts twice: a gain, fixed at this moment. */
const seal = (id: string, name: string, at: number) => {
    const clock = gameClock.get();
    if (!clock) return;
    const { hidden } = hidingTime(
        clock,
        asks.get(),
        replies.get(),
        [],
        at,
        houseRules.get(),
    );
    const minutes = Math.round(hidden / MINUTE);
    if (minutes <= 0) return;
    const penalty: Penalty = {
        id: `curse-${id}-seal`,
        minutes: -minutes,
        reason: `Curse of the ${name}`,
        at,
        seekersAgree: true,
        hidersAgree: true,
    };
    writeRecords({ [`q:penalty-${penalty.id}`]: penalty }, { soon: true });
};

/** The curse which waited for this answer to be shown. */
const playNext = (now: number) => {
    const next = curseNext.get();
    if (!next || gameClock.get()?.foundAt != null || !isUpToDate()) return;
    const answer = replies.get().find((r) => r.key === next.after);
    // A question taken back: the hiders decide what becomes of the card
    if (!askOf(next.after) || !answer || answer.revealAt > now) return;
    if (!records.get()[`q:curse-${next.curse.id}`]) {
        putCurse(next.curse, next.minutes, Math.max(answer.revealAt, next.at));
    }
    writeRecords({ "q:cursenext": null }, { soon: true });
};

/* Asking */

export const isPhotoKey = (key: number) =>
    records.get()[`q:ask-${key}`] !== undefined;

export const sendPhotoAsk = (
    key: number,
    { subject, label }: NonNullable<Queue["photo"]>,
    at = Math.round(gameNow()),
) => {
    markSending("ask", key, at);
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
            ...(records.get()[draftName(key)] !== undefined && {
                [draftName(key)]: null,
            }),
        },
        { soon: true },
    );
};

const pinsOff = list<PinOff & { key: number }>("q:off-");

/** Tells the hiders if the pin of a question just asked is not where we are. */
export const notePinOff = (key: number) => {
    const metres = pinOffNow(key);
    const at = (
        questions.get().find((q) => q.key === key)?.data as
            | { submittedAt?: number }
            | undefined
    )?.submittedAt;
    if (!metres || at === undefined) return;
    writeRecords({ [`q:off-${key}`]: { key, metres, at } }, { soon: true });
};

/** Metres by key, for questions which are still as they were asked. */
export const offPins = computed(
    [pinsOff, questions],
    (all, $questions) =>
        new Map(
            all
                .filter(({ key, at }) =>
                    $questions.some(
                        (q) =>
                            q.key === key &&
                            (q.data as { submittedAt?: number }).submittedAt ===
                                at,
                    ),
                )
                .map(({ key, metres }) => [key, metres]),
        ),
);

const askNow = ({ key, photo }: Queue) => {
    // A pin that was just moved counts where it is now
    commitPinMove();
    if (photo) {
        sendPhotoAsk(key, photo);
        return true;
    }
    const question = questions.get().find((q) => q.key === key);
    if (question?.id === "weather") {
        // As of now, not of when it was written
        const field = weatherField(question.data.metric) ?? question.data.field;
        if (!field) return false;
        updateQuestionData(key, { field });
    }
    if (!submitQuestion(key)) return false;
    notePinOff(key);
    return true;
};

/** Puts a question to the hiders, or on the list until it is allowed. */
export const ask = (wanted: Queue): "asked" | "queued" | "failed" => {
    const now = gameNow();
    // One waiting out its minute must not be overtaken by hand
    const held = queueWaitsUntil(now) !== null && !isDrawn(wanted.key);
    if (blockedNow(now, wanted.key) || held) {
        addWaiting(wanted);
        return "queued";
    }
    if (!askNow(wanted)) return "failed";
    unqueue(wanted.key);
    return "asked";
};

export const askPhoto = (subject: string, label: string) =>
    ask({ key: Math.random(), photo: { subject, label } });

/* A hider whose seekers do not have the app */

/** Plays on this phone only, as hider: what the seekers ask is typed in here. */
export const hidesAlone = computed(
    [room, hider],
    (session, { enabled }) => !session && enabled,
);

/** Whether a question typed in now was asked now. */
export const isAskedAlone = (now = gameNow()) => {
    const clock = gameClock.get();
    return (
        hidesAlone.get() &&
        phaseOf(clock, now) === "seeking" &&
        !isPaused(clock, now)
    );
};

/**
 * Says that the seekers asked this question, which starts the time to answer.
 * In a room their own phone does that.
 */
export const markAsked = (key: number, at = Math.round(gameNow())) => {
    const question = questions.get().find((q) => q.key === key);
    if (!isAskedAlone(at) || !question || isOfCurse(question)) return false;
    if (stageOf(question) !== "draft") return false;
    const change: Record<string, unknown> = { submittedAt: at };
    if (question.id === "weather") {
        // As of now, not of when it was written
        const field = weatherField(question.data.metric) ?? question.data.field;
        if (!field) return false;
        change.field = field;
    }
    return updateQuestionData(key, change);
};

/** For a question just added. The seekers first have to travel for some. */
export const enterAsked = (key: number) =>
    questions.get().find((q) => q.key === key)?.id !== "thermometer" &&
    markAsked(key);

/* Replying */

export const askOf = (key: number) => asks.get().find((a) => a.key === key);
export const replyOf = (key: number) =>
    sentReplies.get().find((r) => r.key === key);
/** Whether a hider sent it, and not a seeker typed the answer in. */
export const isSentReply = (key: number) => replyOf(key) !== undefined;
/** Questions replied to on this phone: whoever did it needs no notice. */
export const ownReplies = new Set<number>();
/** Cards already drawn for a reply that was taken back to change it. */
const drawnBefore = new Map<number, { asked?: number; at: number }>();

/** A pause or rest of the running round: no question is answered in it. */
const standsStill = (now: number) => {
    const clock = gameClock.get();
    return clock?.foundAt === null && isPaused(clock, now);
};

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
    if (standsStill(at)) return;
    const entered = hidesAlone.get()
        ? questions.get().find((q) => q.key === key)
        : undefined;
    // Answered before anybody said that it was asked: both were just now
    if (entered && !(entered.data as { submittedAt?: number }).submittedAt) {
        updateQuestionData(key, { submittedAt: at });
    }
    const asked = askOf(key);
    const deadline = asked ? deadlineOf(asked, gameClock.get()) : at;
    const wait = atDeadline && Number.isFinite(deadline) && deadline > at;
    const before = drawnBefore.get(key);
    const drawnAt =
        replyOf(key)?.drawnAt ??
        (before && before.asked === asked?.at ? before.at : undefined) ??
        undone.get().find((u) => u.key === key && u.asked === asked?.at)
            ?.drawnAt;
    markSending("reply", key, at);
    ownReplies.add(key);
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

/**
 * For seekers: the answer came another way, such as by text message. It counts
 * at once, so that the game goes on; the hiders confirm it when they can.
 */
export const enterReply = (
    key: number,
    patch: Record<string, unknown>,
    label: string,
) => {
    const now = Math.round(gameNow());
    if (standsStill(now)) return;
    const asked = askOf(key);
    // It is not the hiders' fault if it is typed in late
    const deadline = asked ? deadlineOf(asked, gameClock.get()) : now;
    writeRecords(
        {
            [`q:entered-${key}`]: {
                key,
                outcome: "answered",
                at: Math.min(now, Math.round(deadline)),
                revealAt: now,
                patch,
                label,
                entered: room.get()?.name || "Seekers",
            } satisfies Reply,
        },
        { soon: true },
    );
    updateQuestionData(key, { ...patch, answered: true });
};

/** For seekers: takes an entered answer off again. */
export const withdrawEntered = (key: number) => {
    writeRecords({ [`q:entered-${key}`]: null }, { soon: true });
    updateQuestionData(key, { answered: false });
};

/** For hiders: what the seekers entered is right. */
export const confirmEntered = (key: number) => {
    const { entered, ...own } = replyOf(key) ?? {};
    if (!entered) return;
    writeRecords({ [`q:reply-${key}`]: own }, { soon: true });
};

/** Puts the hiders' own reply in the place of one the seekers entered. */
const replaceEntered = (now: number) => {
    for (const { key, at } of enteredReplies.get()) {
        const own = hiderReplies.get().find((r) => r.key === key);
        const question = questions.get().find((q) => q.key === key);
        const asked = (question?.data as { submittedAt?: number } | undefined)
            ?.submittedAt;
        // Asked again since then
        const old = asked !== undefined && at <= asked - SLACK_MS;
        if (!old && (!own || own.revealAt > now)) continue;
        writeRecords({ [`q:entered-${key}`]: null }, { soon: true });
        if (old || !question) continue;
        updateQuestionData(
            key,
            own!.outcome === "answered"
                ? { ...own!.patch, answered: true }
                : { answered: false },
        );
    }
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
    // Theirs from now on, also if a seeker had entered it; undefined is dropped
    const own = { ...old, entered: undefined };
    writeRecords(
        { [`q:reply-${key}`]: { ...own, ...changes } },
        { soon: true },
    );
};

/** Fortuna: a roll before the cards of this question; 0 to go without. */
export const rollFortuna = (key: number, die: number) => {
    const old = replyOf(key);
    if (!old || old.die !== undefined) return;
    writeRecords({ [`q:reply-${key}`]: { ...old, die } }, { soon: true });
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
        if (!asked || asked.at > r.at || !takeBackQuestion(r.key)) continue;
        // Travelling on from the same start: the end follows them again
        const from = travels.get().find((t) => t.key === r.key)?.from;
        if (r.short && from) {
            updateQuestionData(r.key, {
                latB: from.lat,
                lngB: from.lng + 0.00001,
            });
        }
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
        if (!replyOf(key)) continue;
        writeRecords({ [`q:reply-${key}`]: null, [`q:entered-${key}`]: null });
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
    for (const u of allUnasked.get()) {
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

/* Two questions asked at the same moment */

/**
 * For seekers: a question went back to the list, as `first` was asked at the
 * same time. `key` is that of the waiting question.
 */
export const movedBack = atom<{ key: number; first: number } | null>(null);

/** Puts all but one of the open questions back to the front of the list. */
const resolveCrossing = (now: number) => {
    const session = room.get();
    if (!session) return;
    const late = [...crowdedOut(roomValues(session), now)];
    // The earliest last, so that it ends up in front
    for (const [key, first] of late.reverse()) {
        const asked = askOf(key);
        if (!asked) continue;
        const photo = isPhotoKey(key);
        const name = photo ? `q:ask-${key}` : `q:${key}`;
        const asker = room.get()!.state.records[name]?.clientId;
        const again = photo ? nextPhotoKey(key) : key;
        const { subject, label, at } = asked;
        writeRecords(
            {
                [`q:unask-${key}`]: {
                    key,
                    asked: at,
                    at: Math.round(now),
                    first,
                } satisfies Unasked & { first: number },
                [`q:wait-${again}`]: {
                    key: again,
                    ...(photo && { photo: { subject, label } }),
                    by:
                        players.get().find((p) => p.clientId === asker)?.name ??
                        "",
                    at,
                    order:
                        Math.min(0, ...waiting.get().map((w) => w.order)) - 1,
                    first,
                } satisfies Waiting,
                ...(photo && { [name]: null }),
            },
            { soon: true },
        );
        if (!photo) takeBackQuestion(key);
    }
};

const movedNow = () => waiting.get().filter((w) => w.first !== undefined);
const movedId = (w: Waiting) => `${w.key}-${w.at}`;

/** Says once, on every seeker's phone, that a question went back. */
const announceMoved = () => {
    const told = new Set(movedNow().map(movedId));
    return () => {
        for (const w of movedNow()) {
            if (told.has(movedId(w))) continue;
            told.add(movedId(w));
            movedBack.set({ key: w.key, first: w.first! });
        }
    };
};

/** What else is due, for seekers who know the latest news. */
export const dueHooks: ((now: number) => void)[] = [];
/** What a hider does for seekers who do not have the app. */
export const aloneHooks: ((now: number) => void)[] = [];

/** The end of a thermometer which was sent before, and only has to go again. */
const isEnd = (next: Waiting | null) =>
    next?.first !== undefined &&
    questions.get().find((q) => q.key === next.key)?.id === "thermometer";

/** Asks the first of the waiting questions if that is allowed now. */
const sendWaiting = (now: number) => {
    const next = queue.get();
    if (!next || blockedNow(now, next.key)) return;
    if (queueWaitsUntil(now) !== null && !isDrawn(next.key)) return;
    unqueue(next.key);
    const subject = subjectOfQueue(next);
    const vetoed = subject !== null && (!!bannedBy(subject) || isOut(subject));
    if (vetoed || !askNow(next)) return;
    const asked = askOf(next.key);
    if (asked) {
        writeRecords({ [`q:queued-${next.key}`]: { at: asked.at } });
    }
};

/** Tells the other side that what they sent has arrived on this phone. */
const acknowledge = (now: number, seeking: boolean) => {
    const session = room.get();
    if (!session) return;
    const all = records.get();
    const what: Sent = seeking ? "reply" : "ask";
    const list = seeking
        ? sentReplies.get().filter((r) => !r.entered)
        : asks.get().filter((a) => !replyOf(a.key));
    const got: Records = {};
    for (const { key, at } of list) {
        const name = sentName(what, key);
        const sent = all[name] as SentMark | undefined;
        const old = all[gotName(what, key)] as GotMark | undefined;
        // Older versions do not say when they sent it, nor look at this
        if (sent?.of !== at || old?.of === at) continue;
        // Sent from here, before this phone changed sides
        const { clientId, pending } = session.state.records[name];
        if (pending || clientId === session.clientId) continue;
        got[gotName(what, key)] = {
            key,
            of: at,
            at: Math.round(now),
        } satisfies GotMark;
    }
    if (Object.keys(got).length) writeRecords(got, { soon: true });
};

/** Shows held back answers and asks the waiting question once allowed. */
const settle = () => {
    if (working || !isInformed()) return;
    working = true;
    try {
        const now = gameNow();
        const seeking = !hider.get().enabled;
        acknowledge(now, seeking);
        enforceUndos(now, seeking);
        if (seeking) replaceEntered(now);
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
        // Before the waiting question, which it may stop or change
        playNext(now);
        if (seeking) removeAgreed();
        // A drawn question goes before the waiting one
        if (seeking && isUpToDate() && gameClock.get()?.foundAt == null) {
            // First: the hooks count on one open question, and would send the
            // start of a thermometer whose end was put back
            resolveCrossing(now);
            if (isEnd(queue.get())) sendWaiting(now);
            dueHooks.forEach((hook) => hook(now));
        }
        if (hidesAlone.get() && gameClock.get()?.foundAt === null) {
            aloneHooks.forEach((hook) => hook(now));
        }
        if (seeking && isUpToDate()) {
            sendWaiting(now);
            tidyWaiting();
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
    const held = queueWaitsUntil(now);
    const due = [
        ...(held === null ? [] : [held]),
        ...sentReplies.get().map((r) => r.revealAt),
        ...Object.entries(records.get())
            .filter(([key]) => key.startsWith("q:draw-"))
            .map(([, value]) => {
                const draw = value as { at: number; typed?: boolean };
                return draw.at + drawTime(draw);
            }),
        ...(blocked && "until" in blocked && blocked.until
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
            // Without a room it was entered here
            if (!before.has(key) && hiding && room.get()) {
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
    const tellMoved = announceMoved();
    let queued = false;
    const run = () => {
        announce();
        tellMoved();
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
