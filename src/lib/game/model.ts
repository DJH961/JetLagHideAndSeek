/**
 * The game around the questions: clock, asked questions, replies, curses,
 * penalties and results. Pure types and rules; `ledger.ts` keeps the records.
 *
 * All times are server milliseconds, so that every phone counts alike.
 */
import type { GameSize } from "@/lib/edition";

import { type AskType, CARDS, MINUTE } from "./rules";

export interface Span {
    from: number;
    /** Null while it lasts. */
    to: number | null;
}

/** Record `q:game`. Absent until somebody starts the clock. */
export interface GameClock {
    size: GameSize;
    hidingFrom: number;
    hidingMinutes: number;
    /** Set when the seekers start before or after the planned time. */
    seekFrom: number | null;
    foundAt: number | null;
    pauses: Span[];
    /** Who hides in this round, and what the result is saved under. */
    team: string;
    hiders: { clientId: string; name: string }[];
}

/**
 * A question put to the hiders. Worked out from the question itself, except for
 * photo questions, which have only this, as record `q:ask-<key>`.
 */
export interface Ask {
    key: number;
    type: AskType;
    /** As in `subjectOf`, or "photo:<id>". */
    subject: string;
    /** For people: "Radar 500 m". */
    label: string;
    at: number;
    minutes: number;
    /** 1 for the first time, 2 when asked again, and so on. */
    cost: number;
}

export type Outcome = "answered" | "cannot" | "veto" | "randomize";

export interface PhotoRef {
    /** Id and key of the encrypted upload, as from `createSnapshot`. */
    id: string;
    key: string;
    width: number;
    height: number;
}

/** Record `q:reply-<key>`, written by the hiders. */
export interface Reply {
    key: number;
    outcome: Outcome;
    /** When it was sent: this decides whether it was late. */
    at: number;
    /** When the seekers may see it; the same as `at` when sent at once. */
    revealAt: number;
    /** The answer, as fields of the question; for held back answers. */
    patch?: Record<string, unknown>;
    label?: string;
    photos?: PhotoRef[];
    /** When a hider confirmed that the cards were drawn. */
    drawnAt?: number;
    /** A hider is correcting what the seekers already saw. */
    reopened?: boolean;
}

/** Record `q:hold`: a curse which keeps the seekers from asking. */
export interface Hold {
    from: number;
    /** Null until a hider lifts it. */
    until: number | null;
    label: string;
}

/** Record `q:penalty-<id>`. Counts once both sides agreed. */
export interface Penalty {
    id: string;
    minutes: number;
    reason: string;
    /** The question it is about. */
    askKey?: number;
    at: number;
    seekersAgree: boolean;
    hidersAgree: boolean;
}

/** Record `q:result-<id>`; kept over all rounds of a room. */
export interface Result {
    id: string;
    team: string;
    names: string[];
    /** The time that counts, with bonuses and penalties. */
    total: number;
    hidden: number;
    bonus: number;
    penalty: number;
    at: number;
}

/** Record `q:queue`: what the seekers want to ask as soon as allowed. */
export interface Queue {
    /** Key of a draft; for a photo question only a new key. */
    key: number;
    photo?: { subject: string; label: string };
}

/** Record `q:rules`: agreed on by everyone, for all rounds. */
export interface HouseRules {
    /** "block": out for the round. "again": as in the rulebook, at extra cost. */
    veto: "block" | "again";
}

export const DEFAULT_RULES: HouseRules = { veto: "block" };

export type Phase = "none" | "hiding" | "seeking" | "found";

/** Milliseconds of `spans` within a period; an open span lasts until `to`. */
export const overlap = (spans: Span[], from: number, to: number) => {
    // Merged first, so that nothing counts twice
    const sorted = spans
        .map((s) => [Math.max(s.from, from), Math.min(s.to ?? to, to)])
        .filter(([a, b]) => b > a)
        .sort((a, b) => a[0] - b[0]);
    let sum = 0;
    let end = from;
    for (const [a, b] of sorted) {
        sum += Math.max(0, b - Math.max(a, end));
        end = Math.max(end, b);
    }
    return sum;
};

/** When `ms` have passed since `from`, not counting pauses. */
export const after = (from: number, ms: number, pauses: Span[]) => {
    let end = from + ms;
    for (const pause of [...pauses].sort((a, b) => a.from - b.from)) {
        if (pause.from >= end) break;
        if (pause.to === null) return Infinity;
        end += Math.max(0, pause.to - Math.max(pause.from, from));
    }
    return end;
};

export const isPaused = (clock: GameClock | null) =>
    !!clock && clock.pauses.some((p) => p.to === null);

/** When the hiding time ends and the seekers may start. */
export const seekingFrom = (clock: GameClock) =>
    clock.seekFrom ??
    after(clock.hidingFrom, clock.hidingMinutes * MINUTE, clock.pauses);

export const phaseOf = (clock: GameClock | null, now: number): Phase => {
    if (!clock) return "none";
    if (clock.foundAt !== null) return "found";
    return now < seekingFrom(clock) ? "hiding" : "seeking";
};

/** Something tried out before the round has no part in it. */
export const isBeforeRound = (ask: Ask, clock: GameClock | null) =>
    !!clock && ask.at < clock.hidingFrom;

/** Infinity while the game is paused, and for what was asked before it. */
export const deadlineOf = (ask: Ask, clock: GameClock | null) =>
    isBeforeRound(ask, clock)
        ? Infinity
        : after(ask.at, ask.minutes * MINUTE, clock?.pauses ?? []);

/** What the seekers may know of a reply at this time. */
export const isRevealed = (reply: Reply | undefined, now: number) =>
    !!reply && now >= reply.revealAt;

/** The photos the seekers may see by now, newest first. */
export const sentPhotos = (asks: Ask[], replies: Reply[], now: number) =>
    asks
        .filter((ask) => ask.type === "photo")
        .flatMap((ask) => {
            const reply = replies.find((r) => r.key === ask.key);
            return reply?.outcome === "answered" && isRevealed(reply, now)
                ? (reply.photos ?? []).map((photo) => ({
                      photo,
                      ask,
                      at: reply.revealAt,
                  }))
                : [];
        })
        .sort((a, b) => b.at - a.at);

export const isLate = (
    ask: Ask,
    reply: Reply | undefined,
    clock: GameClock | null,
    now: number,
) => (reply?.at ?? now) > deadlineOf(ask, clock);

/** No cards for a late answer, a veto or a randomized question. */
export const cardsFor = (
    ask: Ask,
    reply: Reply | undefined,
    clock: GameClock | null,
    now: number,
): { draw: number; keep: number; times: number } | null => {
    if (reply?.outcome === "veto" || reply?.outcome === "randomize") {
        return null;
    }
    if (isLate(ask, reply, clock, now)) return null;
    return { ...CARDS[ask.type], times: ask.cost };
};

export interface HidingTime {
    /** On the clock, without pauses and late answers. */
    hidden: number;
    /** Lost to late answers. The clock stands still until they are sent. */
    late: number;
    penalty: number;
    /** Hidden minus penalties; bonuses come at the end. */
    total: number;
}

export const hidingTime = (
    clock: GameClock,
    asks: Ask[],
    replies: Reply[],
    penalties: Penalty[],
    now: number,
): HidingTime => {
    const from = seekingFrom(clock);
    const to = Math.max(from, clock.foundAt ?? now);
    if (!Number.isFinite(from)) {
        return { hidden: 0, late: 0, penalty: 0, total: 0 };
    }
    const byKey = new Map(replies.map((r) => [r.key, r]));
    const lateSpans = asks.flatMap((ask): Span[] => {
        const deadline = deadlineOf(ask, clock);
        return Number.isFinite(deadline)
            ? [{ from: deadline, to: byKey.get(ask.key)?.at ?? null }]
            : [];
    });
    const paused = overlap(clock.pauses, from, to);
    const stopped = overlap([...clock.pauses, ...lateSpans], from, to);
    const hidden = to - from - stopped;
    const penalty = penalties
        .filter((p) => p.seekersAgree && p.hidersAgree)
        .reduce((sum, p) => sum + p.minutes * MINUTE, 0);
    return {
        hidden,
        late: stopped - paused,
        penalty,
        total: Math.max(0, hidden - penalty),
    };
};

/** How often a question was asked. Randomize takes the first one back. */
export const timesAsked = (subject: string, asks: Ask[], replies: Reply[]) => {
    const randomized = new Set(
        replies.filter((r) => r.outcome === "randomize").map((r) => r.key),
    );
    return asks.filter((a) => a.subject === subject && !randomized.has(a.key))
        .length;
};

/** Whether the house rules rule this question out for the round. */
export const isVetoed = (
    subject: string,
    asks: Ask[],
    replies: Reply[],
    rules: HouseRules,
) =>
    rules.veto === "block" &&
    asks.some(
        (a) =>
            a.subject === subject &&
            replies.some((r) => r.key === a.key && r.outcome === "veto"),
    );

export type Blocked =
    | { why: "paused" }
    | { why: "hiding"; until: number }
    | { why: "found" }
    | { why: "hold"; until: number | null; label: string }
    | { why: "waiting"; key: number };

export const isHeld = (hold: Hold | null, now: number) =>
    !!hold && (hold.until === null || now < hold.until);

/** What keeps the seekers from asking now; null when they may. */
export const blockedBy = (
    {
        clock,
        asks,
        replies,
        hold,
    }: {
        clock: GameClock | null;
        asks: Ask[];
        replies: Reply[];
        hold: Hold | null;
    },
    now: number,
): Blocked | null => {
    const phase = phaseOf(clock, now);
    if (phase === "found") return { why: "found" };
    if (isPaused(clock)) return { why: "paused" };
    if (phase === "hiding") {
        return { why: "hiding", until: seekingFrom(clock!) };
    }
    if (isHeld(hold, now)) {
        return { why: "hold", until: hold!.until, label: hold!.label };
    }
    const byKey = new Map(replies.map((r) => [r.key, r]));
    const open = asks.find(
        (a) => !isBeforeRound(a, clock) && !isRevealed(byKey.get(a.key), now),
    );
    return open ? { why: "waiting", key: open.key } : null;
};

/** The best run of each team, longest first. */
export const bestResults = (results: Result[]) => {
    const best = new Map<string, Result>();
    for (const result of results) {
        const old = best.get(result.team);
        if (!old || result.total > old.total) best.set(result.team, result);
    }
    return [...best.values()].sort((a, b) => b.total - a.total);
};

/** "1:02:05", or "4:05" below an hour. */
export const formatClock = (ms: number) => {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    const two = (n: number) => String(n).padStart(2, "0");
    const h = Math.floor(seconds / 3600);
    const m = Math.floor(seconds / 60) % 60;
    return h > 0
        ? `${h}:${two(m)}:${two(seconds % 60)}`
        : `${m}:${two(seconds % 60)}`;
};
