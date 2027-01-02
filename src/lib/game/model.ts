/**
 * The game around the questions: clock, asked questions, replies, curses,
 * penalties and results. Pure types and rules; `ledger.ts` keeps the records.
 *
 * All times are server milliseconds, so that every phone counts alike.
 */
import type { Distance, GameSize } from "@/lib/edition";

import { type AskType, cardsOf, MINUTE } from "./rules";

export interface Span {
    from: number;
    /** Null while it lasts. */
    to: number | null;
    /**
     * "rest": besides the time, all planning stands still too. "move": the
     * hiders look for another zone, see `move.ts`; its end is known.
     */
    kind?: "rest" | "move";
    /** Name of who started it. */
    by?: string;
    /** Worked out from the planned rests; never part of a record. */
    planned?: true;
    /** Of a planned one: what it is known by, see `RestCut`. */
    id?: number;
}

/** A rest at the same time each day, such as lunch; "13:15" is the end. */
export interface Rest {
    from: string;
    /** Earlier than `from`: on the next day. */
    to: string;
    /** Where that is the time, such as "Europe/Luxembourg". */
    zone?: string;
}

/** Record `q:cut-<id>`: a planned rest left out, ended early or made longer. */
export interface RestCut {
    /** When it was to start. */
    id: number;
    at: number;
    by: string;
    /** It lasts until then; without, it is over at `at`. */
    to?: number;
}

/**
 * Record `q:resume-<key>`: the clock runs on from `at`, though this question is
 * still open. It never stops the clock again.
 */
export interface Resumed {
    key: number;
    /** When it was asked: the same one asked again is another one. */
    asked: number;
    at: number;
    by: string;
    /** The phone, which alone can undo it; none without a room. */
    client?: string;
}

/** Record `q:game`. Absent until somebody starts the clock. */
export interface GameClock {
    size: GameSize;
    hidingFrom: number;
    hidingMinutes: number;
    /** As agreed, without what was added later; the next round takes it. */
    plannedMinutes?: number;
    /** Set when the seekers start before or after the planned time. */
    seekFrom: number | null;
    foundAt: number | null;
    /** Who ended the round at `foundAt` without the hiders being found. */
    stoppedBy?: string;
    pauses: Span[];
    /** Who hides in this round, and what the result is saved under. */
    team: string;
    hiders: { clientId: string; name: string }[];
    /** Late questions it runs on without; never part of a record. */
    resumed?: Resumed[];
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
    /**
     * When the time to answer starts, if that is later: once it was sent, see
     * `handshake.ts`. Infinity while this phone could not send it. Worked out,
     * never part of a record.
     */
    start?: number;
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
    /** The Veto or Randomize card which was played; may come later. */
    proof?: PhotoRef;
    /** When a hider confirmed that the cards were drawn. */
    drawnAt?: number;
    /** Cards given all the same, as by a Gilded Inquiry. */
    reward?: { draw: number; keep: number };
    /** What a hider rolled for Fortuna before drawing; 0: rather not. */
    die?: number;
    /** For a randomize: what decides the draw. */
    seed?: number;
    /**
     * Name of the seeker who entered it, as record `q:entered-<key>`, because
     * the answer came another way. It counts at once; the hiders confirm or
     * correct it when they can, which makes it a reply of theirs.
     */
    entered?: string;
}

/** Record `q:hold`: a curse which keeps the seekers from asking. */
export interface Hold {
    from: number;
    /** Null until a hider lifts it. */
    until: number | null;
    label: string;
    /** When each one ends, if several curses block at once. */
    ends?: (number | null)[];
}

/**
 * Record `q:curse-<id>`: a curse the hiders played, blocking or not. The texts
 * go along, so that custom ones and other app versions work alike.
 */
export interface Curse {
    id: string;
    /** Id in `curses.ts`; absent for a custom one. */
    card?: string;
    name: string;
    /** What the seekers must do or may not do. */
    task: string;
    at: number;
    /** When it ends by itself; null: until the hiders lift it. */
    until: number | null;
    /** Whether the seekers may not ask while it lasts. */
    blocks: boolean;
    /** What it costs them to fail, in minutes for the hiders. */
    failMinutes?: number;
    /** It is about the next so many questions. */
    questions?: number;
    /** Which questions the hiders foresaw, by key; for a Soothsayer. */
    prophecies?: Record<string, "right" | "wrong">;
    /** Subjects which may not be asked while it is on. */
    banned?: string[];
    /** The seekers say they are done and ask to have it lifted. */
    doneAt?: number;
    /** Optional photo the seekers sent along with it. */
    donePhoto?: PhotoRef;
    /** Lifted by the hiders. */
    liftedAt?: number;
    /** It stopped blocking questions, as what was asked for is done. */
    freedAt?: number;
    /** What is written on a numbered card, see `CurseDeck`. */
    number?: string;
    /** Proof: a photo of the card. */
    photo?: PhotoRef;
    /** While active, the radius of every hiding zone times this. */
    zoneFactor?: number;
    /** While active at the end, the time bonus cards times this. */
    bonusFactor?: number;
    /** What the hiders handed over, by the ids in `curseSpecs.ts`. */
    values?: Record<string, string>;
    /** Their picture of what it is about, such as the car. */
    subject?: PhotoRef;
    /** The seekers' photos by id, so that two can send at once. */
    shots?: Record<string, PhotoRef & { at: number }>;
    /** Where dice, clocks, counters and lists stand, for every phone. */
    tools?: Record<string, number | string>;
    /** What the seekers answer to it, as `values`. */
    answers?: Record<string, string>;
    /** The last time the seekers failed, and who said so. */
    failed?: {
        at: number;
        side: "seekers" | "hiders";
        by: string;
        minutes: number;
    };
    /** Who may not use the app, see `passenger.ts`. */
    passenger?: Passenger;
    /** The question whose answer it was played after. */
    after?: number;
    /** Where the Travel Agent sends the seekers. */
    place?: Place;
    /** The hiders were warned and sent it; why is not for the seekers. */
    despite?: true;
    /** For a Long Shot, see `longShot.ts`. */
    shot?: LongShot;
    /** What it gives away, if the seekers can rely on it; see `mapInfo.ts`. */
    info?: MapInfo;
}

/**
 * What a curse tells the seekers about where the hiders are: not within `km` of
 * any place in `around`, or nearer to `from` than to `to`. Only ever where the
 * seekers were and where they are sent, never a word on the hiders.
 */
export type MapInfo =
    | { km: number; around: { lat: number; lng: number }[] }
    | { from: { lat: number; lng: number }; to: Place };

export interface Place {
    lat: number;
    lng: number;
    name: string;
}

export interface Passenger {
    clientId: string;
    name: string;
    /** When they took the way out for an emergency. */
    leftAt?: number;
}

/**
 * Record `q:kept-<curse>`: at the catch, whether the seekers still had what
 * they had to bring along.
 */
export interface Kept {
    id: string;
    kept: boolean;
    minutes: number;
    reason: string;
    at: number;
    by: string;
}

export interface LongShot {
    /**
     * Around where the seekers were: the hiders are inside. Absent when that is
     * not sure, as the circle would then mislead.
     */
    lat?: number;
    lng?: number;
    km: number;
    /** Time to guess, and how long a wrong or missing guess freezes. */
    guessMinutes: number;
    freezeMinutes: number;
    guess?: Place & { id: string; at: number };
    /** Said by a hider's phone, without a word on where they are. */
    verdict?: "right" | "wrong";
}

/**
 * Record `q:moved-<id>`: the hiders played the Move card. The rulebook has them
 * tell the station they leave; it stays the only place they ever tell.
 */
export interface Moved {
    id: string;
    at: number;
    /** When they must be hidden again. */
    minutes: number;
    from: Place;
}

/**
 * Record `q:deck`: what the numbers on this group's own curse cards stand for.
 * Part of the set-up both sides agree on; kept until it is replaced.
 */
export interface CurseDeck {
    cards: {
        number: string;
        name: string;
        task: string;
        /** Absent: until lifted. */
        minutes?: number;
        blocks?: boolean;
        /** Id in `curses.ts` if it is one of the known ones. */
        card?: string;
    }[];
    by: string;
    at: number;
}

/**
 * Record `q:cursenext`: a curse the hiders play as soon as the seekers see the
 * answer to question `after`. It becomes `q:curse-<curse.id>`, whichever phone
 * does it, and goes before a question the seekers have waiting.
 */
export interface CurseNext {
    after: number;
    /** Complete but for its times, which are set when it is played. */
    curse: Omit<Curse, "at" | "until">;
    minutes: number | null;
    by: string;
    at: number;
}

/**
 * Record `q:trap-<id>`: a time trap, a station of the game anywhere on the map
 * which gives the hiders time once the seekers pass through it. The seekers are
 * told which station it is.
 */
export interface Trap {
    id: string;
    station: { id: string; name: string; lat: number; lng: number };
    at: number;
    /** What it is worth when placed, and by how much it grows. */
    minutes: number;
    growMinutes: number;
    /** Minutes per step; only full steps count. */
    growEvery: number;
    maxMinutes?: number;
    /** When it went off, and what it gave. */
    sprungAt?: number;
    gained?: number;
}

/** Record `q:solo`: one side has no working phone; the other plays for it. */
export interface Solo {
    absent: "seekers" | "hiders";
    by: string;
    at: number;
}

/** What can be changed about a running game; see `setupChange.ts`. */
export interface SetupChange {
    /** As records of the room hold it: `{ area, stations }`. */
    area?: unknown;
    /** Edition, size and other settings which are records. */
    records?: Record<string, unknown>;
}

/** When a curse runs out by itself; its time stands still while paused. */
export const endOf = (
    { at, until }: Pick<Curse, "at" | "until">,
    pauses: Span[] = [],
) => (until === null ? Infinity : after(at, until - at, pauses));

/** Whether a curse still has to be followed. */
export const isActive = (curse: Curse, now: number, pauses: Span[] = []) =>
    curse.liftedAt === undefined && now < endOf(curse, pauses);

/** By how much these curses change zones or bonuses, one applied after the other. */
export const factorOf = (active: Curse[], key: "zoneFactor" | "bonusFactor") =>
    active.reduce((product, c) => product * (c[key] ?? 1), 1);

/** Record `q:plan`: who hides next and for how long; kept until the start. */
export interface RoundPlan {
    /** Client ids; empty while nobody is chosen. */
    hiders: string[];
    team?: string;
    minutes: number;
    by: string;
    at: number;
}

/**
 * Record `q:agree-<clientId>`: this player read the set-up and agrees. It only
 * counts while `what` is still the set-up of now, see `setupText`.
 */
export interface Agreement {
    clientId: string;
    name: string;
    what: string;
    at: number;
}

/**
 * Record `q:travel-<key>`: the seekers sent the start of a thermometer, whose
 * question stays a draft until they send the end.
 */
export interface Travel {
    key: number;
    from: { lat: number; lng: number };
    /** The distance they chose to travel at least. */
    distance: Distance;
    at: number;
}

/**
 * Record `q:reveal-<clientId>`: where a hider hid. Written only by that hider,
 * by hand, and only after the round is over.
 */
export interface Reveal {
    name: string;
    station: { name: string; lat: number; lng: number };
    spot?: { lat: number; lng: number };
    at: number;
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

/**
 * Record `q:request-<id>`: what one side asks for and the other agrees to.
 * Stays once settled, so that a phone which was offline learns of it too.
 */
export type Request = {
    id: string;
    label: string;
    by: "seekers" | "hiders";
    at: number;
    state: "open" | "agreed" | "declined";
} & (
    | {
          type: "delete";
          key: number;
          /** Only makes it a draft again, to be changed or dropped. */
          back?: boolean;
          /**
           * The hiders turned down a thermometer which ended this many metres
           * too early. Agreed from the start; the seekers travel on.
           */
          short?: number;
      }
    | {
          /** A house rule to be changed during a game. */
          type: "rules";
          /** Who asks. */
          name?: string;
          change: Partial<HouseRules>;
      }
    | {
          /** Stations to be used or left out during a game. */
          type: "stations";
          name?: string;
          on: string[];
          off: string[];
      }
    | {
          /**
           * The hiders want another hiding zone after the hiding time, or
           * another spot in the endgame. It must never say which of the two,
           * as that would tell of the endgame, nor where they are.
           */
          type: "zone";
          name?: string;
          /** They played this card: agreed from the start. */
          card?: "move";
      }
    | {
          /** The game area, stations or settings during a game. */
          type: "setup";
          name?: string;
          setup: SetupChange;
      }
    | {
          type: "block";
          why: "hold" | "hiding" | "paused" | "waiting";
          /** When asking should have been possible again. */
          since: number;
          /** When the block ends by itself, if it does. */
          until: number | null;
          /** What makes up for it: time off the total, or less to answer. */
          lost: "time" | "answer";
          /** The question that waits, and the minutes to answer it. */
          key: number;
          minutes: number;
          /** For "waiting": the question whose answer is missing. */
          open?: number;
          /** Set on agreement: up to when the lost time was made good. */
          to?: number;
      }
);

/** Record `q:result-<id>`; kept over all rounds of a room. */
export interface Result {
    id: string;
    team: string;
    names: string[];
    /** The time that counts, with bonuses and penalties. */
    total: number;
    hidden: number;
    bonus: number;
    /** Curses the seekers failed; their minutes are part of `bonus`. */
    gains?: { reason: string; minutes: number }[];
    /** By how much a curse raised the bonus; absent: not at all. */
    factor?: number;
    /** Percentage bonus cards: this share of `hidden`, part of `bonus`. */
    percent?: number;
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
    /**
     * Single questions switched on or off, by subject without the level of a
     * division: "matching:sea", "weather:wind". See `isAsked` in `rules.ts`.
     */
    picks?: Record<string, boolean>;
    /**
     * The regional game by area pack, and what is switched on or off in it. It
     * counts only while the game is played there, so nothing of it follows into
     * another area.
     */
    regional?: Record<string, { on: boolean; picks?: Record<string, boolean> }>;
    /** Only `false` leaves out all measuring questions. */
    measuring?: boolean;
    /** Only the first four levels of divisions. */
    xLevels?: boolean;
    /** Fewer sizes of each. */
    xRadar?: boolean;
    xThermometer?: boolean;
    /** 20 other photo questions in place of the usual ones. */
    xPhotos?: boolean;
    /** No question again before all others of its category were asked. */
    xOnce?: boolean;
    /** More cards for a "no". */
    xNo?: boolean;
    /** The hiders start with a veto. */
    xVeto?: boolean;
    /** 12 more curses. */
    xCurses?: boolean;
    /** Absent: the photo questions of the rulebook for the size of the game. */
    photos?: PhotoSettings;
    /** How long a misclick can be taken back alone; 0 for never. */
    undoSeconds?: number;
    /** Time to answer; absent: as in the rulebook. */
    minutes?: number;
    photoMinutes?: number;
    /**
     * What `minutes` was before each change, so that a question keeps the time
     * it was asked with.
     */
    minutesBefore?: { until: number; minutes: number }[];
    /** Late answers stop the clock, unless switched off. */
    clockStops?: boolean;
    /** No time limit: nothing counts down, and no answer is late. */
    noTimer?: boolean;
    /** In the rulebook they bring no cards either; off at first. */
    noCards?: boolean;
    /** Either side may let the clock run on without the answer; on at first. */
    lateResume?: boolean;
    /** A minute for a curse between two waiting questions; on at first. */
    queueGap?: boolean;
    /** A question copied elsewhere can be pasted into the menu; off at first. */
    paste?: boolean;
    /** Randomize may draw the same question again; only `false` forbids it. */
    randomizeSame?: boolean;
    /** Time for the drawn question; absent: "new", the full time. */
    randomizeTime?: "new" | "rest";
    /**
     * Where hiding is allowed at the edge of the map. Absent: "inside", so only
     * the part of a zone within the map; "zone": the full zone, also outside.
     */
    edge?: "inside" | "zone";
    /** Distances to choose from, instead of those of the edition and size. */
    distances?: Partial<Record<"radius" | "thermometer", Distance[]>>;
    /** Radars longer than the game area is wide; blocked unless true. */
    longRadars?: boolean;
    /** Any thermometer distance, as for radars; off unless true. */
    freeThermometer?: boolean;
    /**
     * Which tentacles can be asked; absent: by the size of the game. Read all
     * of it through `tentacleLevel` and its neighbors in `rules.ts`.
     */
    tentacles?: "none" | "near" | "both";
    /** Their distances; absent: those of the edition. */
    tentacleNear?: Distance;
    tentacleFar?: Distance;
    /** Older rules: all tentacles in a small game too. Not written any more. */
    smallTentacles?: boolean;
    /** Any radar distance besides those listed; only `false` forbids it. */
    freeRadar?: boolean;
    /** Rests at fixed times of the day; see `rests.ts`. */
    rests?: Rest[];
    /** The rests before each change in a game, so that past ones stay. */
    restsBefore?: { until: number; rests: Rest[] }[];
    /** Ids of printed cards the hiders may not play, see `localCurses.ts`. */
    cardsOff?: string[];
    /**
     * The questions which the show has and the rulebook has not, see
     * `isExtra`; only `false` leaves them out.
     */
    extras?: boolean;
    /** The hiders draw in the app, see `hiderDeck.ts`; absent: real cards. */
    appCards?: AppCards;
}

export interface AppCards {
    /** Besides the base game. */
    sets?: ("expansion" | "area")[];
    /** More time bonuses and powerups, so that more curses do not crowd them. */
    balanced?: boolean;
}

/** The minutes which held for a map question asked at `at`. */
export const minutesAt = (rules: HouseRules, at: number) =>
    rules.minutesBefore?.find((b) => at < b.until)?.minutes ?? rules.minutes;

export interface PhotoSettings {
    /** Ids switched on or off, whatever the size of the game. */
    picked?: Record<string, boolean>;
    custom?: CustomPhoto[];
}

export interface CustomPhoto {
    id: string;
    name: string;
    must?: string;
}

export const DEFAULT_RULES: HouseRules = { veto: "block" };

export const UNDO_SECONDS = 30;

/** How long a tap can be taken back without asking the other side. */
export const undoMs = (rules: HouseRules) =>
    (rules.undoSeconds ?? UNDO_SECONDS) * 1000;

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
    // Up to where pauses are counted: a rest may lie within a pause
    let done = from;
    for (const pause of [...pauses].sort((a, b) => a.from - b.from)) {
        if (pause.from >= end) break;
        if (pause.to === null) return Infinity;
        end += Math.max(0, pause.to - Math.max(pause.from, done));
        done = Math.max(done, pause.to);
    }
    return end;
};

/** Time still to pass until `end`, without the rests which come first. */
export const timeLeft = (end: number, now: number, clock: GameClock | null) =>
    end <= now || !Number.isFinite(end)
        ? end - now
        : end - now - overlap(clock?.pauses ?? [], now, end);

/** What the time stands still for at this moment; a rest goes first. */
export const pauseAt = (clock: GameClock | null, now: number) => {
    const on =
        clock?.pauses.filter(
            (p) => p.to === null || (p.from <= now && now < p.to),
        ) ?? [];
    return on.find((p) => p.kind === "rest") ?? on[0];
};

/** Without a time: whether somebody paused it by hand. */
export const isPaused = (clock: GameClock | null, now = Infinity) =>
    pauseAt(clock, now) !== undefined;

/** The clock as it is kept: planned rests are worked out anew each time. */
export const clockToKeep = (clock: GameClock): GameClock => ({
    ...clock,
    resumed: undefined,
    pauses: clock.pauses.filter((p) => !p.planned),
});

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
        : after(ask.start ?? ask.at, ask.minutes * MINUTE, clock?.pauses ?? []);

/** Played without a time limit. */
export const isUntimed = (ask: Pick<Ask, "minutes">) =>
    ask.minutes === Infinity;

/** Time since it was asked, without pauses; null during one. */
export const answerSpent = (ask: Ask, now: number, clock: GameClock | null) => {
    const left = answerLeft(ask, now, clock);
    return Number.isFinite(left)
        ? Math.max(0, ask.minutes * MINUTE - left)
        : null;
};

/** Time left to answer: all of it until the question has been sent. */
export const answerLeft = (ask: Ask, now: number, clock: GameClock | null) =>
    timeLeft(
        deadlineOf(ask, clock),
        ask.start === undefined || ask.start === Infinity
            ? now
            : Math.max(now, ask.start),
        clock,
    );

/** Record `q:drawdone-<key>`: the question drawn for it has been made. */
export interface DrawMark {
    /** When the randomize was sent. */
    reply: number;
    /** None if nothing was left to draw. */
    key?: number;
    /** The seekers still have to submit it. */
    draft?: boolean;
}

/** The hiders took a reply back. */
export interface Undone {
    key: number;
    /** When the question was asked, and when the reply was sent. */
    asked: number;
    reply: number;
    at: number;
    /** Whether the seekers could see it, so that they may be told. */
    shown: boolean;
    number?: number;
    /** Cards drawn for it are not drawn again. */
    drawnAt?: number;
}

/** The seekers took a question back. */
export interface Unasked {
    key: number;
    asked: number;
    at: number;
    number?: number;
}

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

/** Since when the clock runs on without the answer to this question. */
export const resumeOf = (ask: Ask, clock: GameClock | null) =>
    clock?.resumed?.find((r) => r.key === ask.key && r.asked === ask.at);

/** The late questions for which the clock stands still at this moment. */
export const stoppingAsks = (
    clock: GameClock | null,
    asks: Ask[],
    replies: Reply[],
    now: number,
    rules: HouseRules = DEFAULT_RULES,
) =>
    rules.clockStops === false ||
    phaseOf(clock, now) !== "seeking" ||
    isPaused(clock, now)
        ? []
        : asks.filter(
              (ask) =>
                  now > deadlineOf(ask, clock) &&
                  !resumeOf(ask, clock) &&
                  // One held back was sent in time
                  !replies.some((r) => r.key === ask.key),
          );

/** How curses change what a question gives. */
export interface CardEffect {
    /** Cards more to draw. */
    extra?: number;
    keepAll?: boolean;
    /** Cards more to keep. */
    keepMore?: number;
    triple?: boolean;
    /** The seekers got a "no", which counts in expert mode. */
    no?: boolean;
    /** The hiders may roll a die for twice the cards or none. */
    die?: boolean;
    /** Why there are none. */
    none?: string;
}

/** No cards for a late answer, a veto or a randomized question. */
export const cardsFor = (
    ask: Ask,
    reply: Reply | undefined,
    clock: GameClock | null,
    now: number,
    rules: HouseRules = DEFAULT_RULES,
    effect: CardEffect = {},
): { draw: number; keep: number; times: number } | null => {
    if (reply?.reward) return { ...reply.reward, times: 1 };
    if (reply?.outcome === "veto" || reply?.outcome === "randomize") {
        return null;
    }
    if (rules.noCards === true && isLate(ask, reply, clock, now)) return null;
    if (effect.none) return null;
    if (reply?.die && reply.die <= 3) return null;
    const { draw, keep } = cardsOf(ask.type, rules.xNo, effect.no);
    const twice = reply?.die ? 2 : 1;
    const drawn = (draw + (effect.extra ?? 0)) * twice;
    const kept = (keep + (effect.keepMore ?? 0)) * twice;
    return {
        draw: drawn,
        keep: effect.keepAll ? drawn : Math.min(drawn, kept),
        times: ask.cost * (effect.triple ? 3 : 1),
    };
};

export interface HidingTime {
    /** On the clock, without pauses and late answers. */
    hidden: number;
    /** Lost to late answers, until they are sent or somebody resumes. */
    late: number;
    penalty: number;
    /** Hidden minus penalties; bonuses come at the end. */
    total: number;
}

/** The agreed gains of the hiders, such as for a failed curse. */
export const gainsOf = (penalties: Penalty[]) =>
    penalties
        .filter((p) => p.seekersAgree && p.hidersAgree && p.minutes < 0)
        .map((p) => ({ reason: p.reason, minutes: -p.minutes }));

export const gainMs = (gains: { minutes: number }[] = []) =>
    gains.reduce((sum, g) => sum + g.minutes * MINUTE, 0);

export const hidingTime = (
    clock: GameClock,
    asks: Ask[],
    replies: Reply[],
    penalties: Penalty[],
    now: number,
    rules: HouseRules = DEFAULT_RULES,
): HidingTime => {
    const from = seekingFrom(clock);
    const to = Math.max(from, clock.foundAt ?? now);
    if (!Number.isFinite(from)) {
        return { hidden: 0, late: 0, penalty: 0, total: 0 };
    }
    const byKey = new Map(replies.map((r) => [r.key, r]));
    const stops = rules.clockStops !== false;
    const lateSpans = (stops ? asks : []).flatMap((ask): Span[] => {
        const from = deadlineOf(ask, clock);
        const to = Math.min(
            byKey.get(ask.key)?.at ?? Infinity,
            resumeOf(ask, clock)?.at ?? Infinity,
        );
        return Number.isFinite(from)
            ? [{ from, to: Number.isFinite(to) ? to : null }]
            : [];
    });
    const paused = overlap(clock.pauses, from, to);
    const stopped = overlap([...clock.pauses, ...lateSpans], from, to);
    const hidden = to - from - stopped;
    // Below zero is a gain of the hiders, which counts with the bonuses
    const penalty = penalties
        .filter((p) => p.seekersAgree && p.hidersAgree && p.minutes > 0)
        .reduce((sum, p) => sum + p.minutes * MINUTE, 0);
    return {
        hidden,
        late: stopped - paused,
        penalty,
        total: Math.max(0, hidden - penalty),
    };
};

/** How many questions were asked in a round. A randomized one never was. */
export const askedInRound = (
    asks: Ask[],
    replies: Reply[],
    clock: GameClock | null,
) =>
    asks.filter(
        (a) =>
            !isBeforeRound(a, clock) &&
            !replies.some((r) => r.key === a.key && r.outcome === "randomize"),
    ).length;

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
    rules: Pick<HouseRules, "veto" | "xOnce">,
) =>
    // There it is like any question which was asked, see `usedUp`
    !rules.xOnce &&
    rules.veto === "block" &&
    asks.some(
        (a) =>
            a.subject === subject &&
            replies.some((r) => r.key === a.key && r.outcome === "veto"),
    );

export type Blocked =
    | { why: "paused"; rest?: boolean; until?: number }
    | { why: "hiding"; until: number }
    | { why: "found" }
    | {
          why: "hold";
          until: number | null;
          label: string;
          /** How many curses block, if more than one. */
          count?: number;
      }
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
    const pause = pauseAt(clock, now);
    if (pause) {
        const known =
            pause.to !== null && !isPaused(clock) ? { until: pause.to } : {};
        return {
            why: "paused",
            ...(pause.kind === "rest" && { rest: true }),
            ...known,
        };
    }
    if (phase === "hiding") {
        return { why: "hiding", until: seekingFrom(clock!) };
    }
    if (isHeld(hold, now)) {
        const { until, label, ends = [] } = hold!;
        const count = ends.filter((end) => end === null || now < end).length;
        return { why: "hold", until, label, ...(count > 1 && { count }) };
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
