/** Keeps the map in step with a live room. No React. */
import { persistentAtom } from "@nanostores/persistent";
import { atom } from "nanostores";

import {
    additionalMapGeoLocations,
    customStations,
    disabledStations,
    displayHidingZones,
    displayHidingZonesOptions,
    disregardedStations,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoLocation,
    polyGeoJSON,
    questions,
    triggerLocalRefresh,
    updateQuestionData,
    useCustomStations,
} from "@/lib/context";
import { crowdedOut } from "@/lib/game/crossing";
import type { Resumed } from "@/lib/game/model";
import { noGps } from "@/lib/gps";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import { questionHash } from "@/maps/hiderAnswer";
import { type Question, questionSchema } from "@/maps/schema";

import { createRoom, ShareNotFoundError, syncRoom } from "./api";
import {
    decryptJson,
    encryptEntries,
    encryptJson,
    importKey,
    toBase64Url,
} from "./crypto";
import { gameEvent, roundCount, roundNews } from "./gameEvents";
import {
    LOCATION_FRESH_MS,
    type Player,
    players,
    type Presence,
    type Role,
    shareLocation,
    stageOf,
    visibleTo,
} from "./gameRoom";
import {
    GOT,
    mergeMarks,
    sendings,
    SENT,
    type Sent,
    type SentMark,
    sentName,
} from "./handshake";
import { type Live, type LiveState, openLive, type Touch } from "./live";
import {
    applyGameArea,
    applyStations,
    onMapReplace,
    parseGameArea,
    parseStations,
    readGameArea,
    readMapState,
    readStations,
    replaceMap,
    sameJson,
} from "./mapState";
import {
    groupOf,
    isCombinable,
    mergeCurse,
    type MergedQuestion,
    mergeQuestion,
    mergeSettings,
} from "./merge";
import {
    applyResponse,
    type Combinable,
    createRoomState,
    markSent,
    type Merge,
    outgoingChanges,
    type PlainEntry,
    type PlainResponse,
    type RoomRecords,
    type RoomState,
    same,
    trackLocal,
} from "./room";
import {
    buildPresence,
    currentFix,
    parsePresence,
    pauseSeekerLocation,
    stopSeekerLocation,
    watchSeekerLocation,
} from "./seekerLocation";
import type { SyncResponse } from "./types";

export interface RoomSession {
    id: string;
    key: string;
    clientId: string;
    name: string;
    state: RoomState;
    joinedAt: number;
    /** The role the questions on the map belong to. */
    role?: Role;
}

export interface RoomStatus {
    state: "off" | "syncing" | "live" | "offline" | "gone";
    lastSyncAt: number | null;
    clients: { clientId: string; name: string; seenAt: number }[];
}

export const room = persistentAtom<RoomSession | null>("room", null, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

const OFF: RoomStatus = { state: "off", lastSyncAt: null, clients: [] };
export const roomStatus = atom<RoomStatus>(OFF);
/** Counts the rooms made on this phone; joining one does not count. */
export const roomStarted = atom(0);

/** So that rejoining a room doesn't list this phone twice. */
const lastMembership = persistentAtom<{ id: string; clientId: string } | null>(
    "roomMembership",
    null,
    { encode: JSON.stringify, decode: JSON.parse },
);

export interface RoomDeps {
    api: { createRoom: typeof createRoom; syncRoom: typeof syncRoom };
    now: () => number;
    setTimeout: (run: () => void, ms: number) => unknown;
    clearTimeout: (timer: unknown) => void;
    isVisible: () => boolean;
    /** Each returns a function which removes the listener. */
    onVisibilityChange: (listener: () => void) => () => void;
    onOnline: (listener: () => void) => () => void;
    /** Absent: polling only. */
    openLive?: typeof openLive;
}

const listen = (target: EventTarget | undefined, type: string) => {
    return (listener: () => void) => {
        target?.addEventListener(type, listener);
        return () => target?.removeEventListener(type, listener);
    };
};

const defaultDeps: RoomDeps = {
    api: { createRoom, syncRoom },
    now: () => Date.now(),
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: (timer) => clearTimeout(timer as any),
    isVisible: () =>
        typeof document === "undefined" ||
        document.visibilityState === "visible",
    onVisibilityChange: (listener) =>
        listen(
            typeof document === "undefined" ? undefined : document,
            "visibilitychange",
        )(listener),
    onOnline: (listener) =>
        listen(
            typeof window === "undefined" ? undefined : window,
            "online",
        )(listener),
    openLive,
};

let deps = defaultDeps;

export const setRoomDeps = (overrides: Partial<RoomDeps>) => {
    // Another server has no live connection unless it brings its own
    const live = overrides.api ? undefined : openLive;
    deps = { ...defaultDeps, openLive: live, ...overrides };
};

const POLL_MS = 10_000;
const BUSY_POLL_MS = 5000;
/** For hiders while a seeker shares a location. */
const FOLLOW_POLL_MS = 3000;
const BUSY_MS = 2 * 60_000;
/** The server stores a phone's presence at most this often. */
const PRESENCE_MS = 5000;
const MOVED_M = 15;
const MAX_BACKOFF_MS = 60_000;
const DEBOUNCE_MS = 1000;
/** With a live connection, for drafts and what came up during a sync. */
const LIVE_DEBOUNCE_MS = 200;
/** Without one, for seekers while somebody works on a draft. */
const DRAFT_POLL_MS = 1000;
const DRAFT_BUSY_MS = 30_000;
/** Without one, while this phone waits to hear that a question arrived. */
const HANDSHAKE_POLL_MS = 1000;
/** For so long, an edit replaced by another seeker is worth a word. */
const RECENT_EDIT_MS = 10_000;
/** The longest wait while something is unsent and someone is looking. */
const UNSENT_BACKOFF_MS = 15_000;
const QUESTION = "q:";
/*
 * Besides questions. Their keys start like those of questions because the
 * server accepts no others; older versions pass them on untouched.
 */
/** Where to get the prepared game area; see `roomPrepare.ts`. */
const PREPARED = "q:prepared";
/** The seekers' list; kept from hiders like drafts are. */
const DISREGARDED = "q:disregarded";
/** A question the seekers ignore, one record each so that two taps both win. */
const IGNORED = "q:ignored-";
/** One side has no working phone; see `lib/game`. */
const SOLO = "q:solo";
/** When the current round began, and who started it. */
const ROUND = "q:round";
/** The picture and colour of a player; see `lib/portraits.ts`. */
const LOOK = "q:look-";
/** What a new round leaves alone, besides the game area; see `lib/game`. */
const isLasting = (key: string) =>
    key === PREPARED ||
    key === "q:rules" ||
    key === "q:plan" ||
    key === "q:deck" ||
    key === "q:size" ||
    key.startsWith(LOOK) ||
    /^q:(result|agree)-/.test(key);
/** All a hider may change about a question. */
const ANSWER_FIELDS = [
    "answered",
    "within",
    "warmer",
    "same",
    "lengthComparison",
    "none",
    "hiderCloser",
    "higher",
];

/** Written once: whoever asks a photo question first has asked it. */
const PHOTO_ASK = "q:ask-";
/** When the list sent a question: of the same phone as the question itself. */
const QUEUED = "q:queued-";
/** The clock runs on without an answer: the first tap counts. */
const RESUMED = "q:resume-";
/** Its round note, which has to name the same player. */
const RESUME_NOTE = "q:flag-resume-";
const RULES = "q:rules";
const CURSE = "q:curse-";

const isMark = (key: string) => key.startsWith(SENT) || key.startsWith(GOT);

const combinable: Combinable = (key, base, value) =>
    key === RULES ||
    isMark(key) ||
    key.startsWith(CURSE) ||
    key.startsWith(RESUMED) ||
    key.startsWith(RESUME_NOTE) ||
    key.startsWith(LOOK)
        ? value !== null
        : key.startsWith(PHOTO_ASK)
          ? base === null
          : key.startsWith(QUEUED) || isCombinable(key, base, value);

const track = (state: RoomState, local: RoomRecords, now: number) =>
    trackLocal(state, local, now, combinable);

const myRole = (): Role => (hider.get().enabled ? "hider" : "seeker");

/** A question as it is synced: without what each phone decides for itself. */
const toRecord = (question: Question) => {
    const data: any = { ...question.data };
    delete data.collapsed;
    delete data.hidden;
    delete data.pinHidden;
    delete data.drag;
    // The lock is for everyone, but only drafts have one
    if (!data.pinLocked || submittedAt(question) !== undefined) {
        delete data.pinLocked;
    }
    if (data.cat) {
        // Derived while evaluating
        data.cat = { ...data.cat };
        delete data.cat.zoneName;
    }
    return JSON.parse(
        JSON.stringify({ id: question.id, key: question.key, data }),
    );
};

const parseQuestion = (key: string, value: any): Question | null => {
    const number = Number(key.slice(QUESTION.length));
    if (!Number.isFinite(number)) return null;
    const result = questionSchema.safeParse({ ...value, key: number });
    return result.success ? result.data : null;
};

const parseArea = (value: any) => {
    try {
        return {
            area: parseGameArea(value?.area),
            stations: parseStations(value?.stations),
        };
    } catch {
        return null;
    }
};

const parseDisregarded = (value: unknown) =>
    Array.isArray(value)
        ? [...new Set(value.filter((x) => typeof x === "string"))].sort()
        : null;

/** The normal form of a remote record, or null when it is unusable. */
const normalize = (key: string, value: unknown): unknown => {
    if (key === "area") {
        const parsed = parseArea(value);
        return parsed && JSON.parse(JSON.stringify(parsed));
    }
    if (key === DISREGARDED) return parseDisregarded(value);
    if (key.startsWith(IGNORED)) return value === true || null;
    const question = parseQuestion(key, value);
    return question && toRecord(question);
};

/** What the map holds, in the same normal form as remote records. */
function storeRecords(): RoomRecords {
    const records: RoomRecords = {};
    // Otherwise they would echo forever.
    const add = (key: string, value: unknown) => {
        records[key] = normalize(key, value) ?? value;
    };
    add(
        "area",
        JSON.parse(
            JSON.stringify({ area: readGameArea(), stations: readStations() }),
        ),
    );
    for (const question of questions.get()) {
        add(QUESTION + question.key, toRecord(question));
        if (question.data.hidden) add(IGNORED + question.key, true);
    }
    const disregarded = disregardedStations.get();
    if (disregarded.length) add(DISREGARDED, disregarded);
    return records;
}

/** Questions a hider is not shown, as another one was asked first. */
type Crowd = ReadonlyMap<number, number>;
const crowdOf = (records: RoomRecords): Crowd =>
    crowdedOut(records, deps.now() + (room.get()?.state.clockOffset ?? 0));

const isVisibleRecord = (
    role: Role,
    key: string,
    value: unknown,
    crowd: Crowd,
) => {
    const question = parseQuestion(key, value);
    return (
        !!question &&
        visibleTo(role, question) &&
        (role === "seeker" || !crowd.has(question.key))
    );
};

/** Whether the seekers can't use the app, so that hiders ask for them. */
const seekersAbsent = (state: RoomState) =>
    (state.records[SOLO]?.value as { absent?: string } | null | undefined)
        ?.absent === "seekers";

/**
 * A draft a hider writes for absent seekers: on this phone only until asked,
 * as hiders publish no questions.
 */
const isOwnDraft = (key: string, value: unknown) => {
    const state = room.get()?.state;
    if (!state || state.records[key] || !seekersAbsent(state)) return false;
    const question = parseQuestion(key, value);
    return !!question && stageOf(question) === "draft";
};

const ignore = (question: Question, hidden: boolean) =>
    ({ ...question, data: { ...question.data, hidden } }) as Question;

/** `record` with the answer of `answer`. */
const withAnswer = (record: any, answer: any) => {
    const data = { ...record.data };
    const fields =
        record.id === "tentacles"
            ? [...ANSWER_FIELDS, "location"]
            : ANSWER_FIELDS;
    for (const field of fields) {
        if (answer.data[field] === undefined) delete data[field];
        else data[field] = answer.data[field];
    }
    return { ...record, data };
};

/**
 * The records this phone stands for. A record the room holds in a form this
 * phone can't use is passed through, so that it is neither deleted nor
 * overwritten. For hiders, so is every question they can't see, and of the
 * others only the answer is theirs to change.
 */
function localRecords(state: RoomState, role: Role): RoomRecords {
    const own = storeRecords();
    const records: RoomRecords = role === "hider" ? { area: own.area } : own;
    const crowd = role === "hider" ? crowdOf(recordValues(state)) : new Map();
    for (const [key, { value }] of Object.entries(state.records)) {
        if (value === null) continue;
        if (!normalize(key, value)) {
            records[key] = value;
        } else if (role === "hider" && key.startsWith(QUESTION)) {
            records[key] =
                own[key] && isVisibleRecord(role, key, value, crowd)
                    ? normalize(key, withAnswer(value, own[key]))
                    : value;
        }
    }
    return records;
}

let applying = false;
/** Changes whenever the room does, so that late responses are dropped. */
let generation = 0;

const submittedAt = (question: Question) =>
    (question.data as { submittedAt?: number }).submittedAt;

/** A submitted question is locked on the map. */
const lock = (question: Question) => {
    if (submittedAt(question) !== undefined) {
        (question.data as any).drag = false;
    }
    return question;
};

/**
 * Puts the merged records into the stores, as far as `role` may see them.
 * `before` is what the stores hold.
 */
function showRecords(before: RoomRecords, after: RoomRecords, role: Role) {
    applying = true;
    try {
        if (!sameJson(before.area, after.area)) {
            const parsed = parseArea(after.area);
            if (parsed) {
                applyGameArea(parsed.area);
                applyStations(parsed.stations);
            }
        }

        const disregarded = role === "seeker" ? after[DISREGARDED] : undefined;
        if (!sameJson(before[DISREGARDED], disregarded)) {
            disregardedStations.set(parseDisregarded(disregarded) ?? []);
        }

        const crowd = role === "hider" ? crowdOf(after) : new Map();
        const visible = (key: string) => {
            const value = after[key];
            if (role === "seeker") return value;
            if (value === undefined) {
                return isOwnDraft(key, before[key]) ? before[key] : undefined;
            }
            return isVisibleRecord(role, key, value, crowd) ? value : undefined;
        };
        const current = questions.get();
        const next: Question[] = [];
        let modified = false;
        const present = new Set<string>();
        for (const question of current) {
            const key = QUESTION + question.key;
            present.add(key);
            const value = visible(key);
            if (sameJson(before[key], value)) {
                next.push(question);
                continue;
            }
            if (value === undefined) {
                modified = true;
                continue;
            }
            const remote = parseQuestion(key, value);
            if (!remote) {
                next.push(question);
                continue;
            }
            const { collapsed, hidden, pinHidden, drag } = question.data as any;
            Object.assign(remote.data, {
                collapsed,
                hidden,
                ...(pinHidden && { pinHidden }),
                drag,
            });
            const wasSubmitted = submittedAt(question) !== undefined;
            if (wasSubmitted !== (submittedAt(remote) !== undefined)) {
                (remote.data as any).drag = wasSubmitted;
            }
            next.push(remote);
            modified = true;
        }
        for (const key of Object.keys(after)) {
            if (!key.startsWith(QUESTION) || present.has(key)) continue;
            const remote = parseQuestion(key, visible(key));
            if (remote) {
                next.push(lock(remote));
                modified = true;
            }
        }
        // What the seekers ignore, on every seeker's phone
        if (role === "seeker") {
            next.forEach((question, i) => {
                const key = IGNORED + question.key;
                const hidden = after[key] === true;
                const arrived = !present.has(QUESTION + question.key);
                if (
                    (arrived || (before[key] === true) !== hidden) &&
                    !!question.data.hidden !== hidden
                ) {
                    next[i] = ignore(question, hidden);
                    modified = true;
                }
            });
        }
        if (modified) questions.set(next);
    } finally {
        applying = false;
    }
}

const recordValues = (state: RoomState): RoomRecords =>
    Object.fromEntries(
        Object.entries(state.records)
            .filter(([, record]) => record.value !== null)
            .map(([key, record]) => [key, record.value]),
    );

/* Players and location */

/** The last presence the server got from this phone. */
let sentPresence: Presence | null = null;
let sentAt = 0;
let changedAt = -Infinity;

const myPresence = (session: RoomSession) =>
    buildPresence(
        session.name,
        hider.get().enabled,
        shareLocation.get(),
        currentFix(),
        session.state.clockOffset,
    );

/** Shows my own entry as it is now, also while offline. */
function showPlayers(list: Player[] = players.get(), seenAt?: number) {
    const session = room.get();
    if (!session) return;
    const old = list.find((p) => p.clientId === session.clientId);
    const me: Player = {
        ...myPresence(session),
        clientId: session.clientId,
        seenAt:
            seenAt ??
            old?.seenAt ??
            deps.now() + (session.state.clockOffset ?? 0),
        isMe: true,
    };
    players.set(old ? list.map((p) => (p === old ? me : p)) : [...list, me]);
}

/** Metres; good enough for short distances. */
const distance = (
    a: { lat: number; lng: number },
    b: { lat: number; lng: number },
) =>
    111_195 *
    Math.hypot(
        a.lat - b.lat,
        (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180),
    );

/** A sync as soon as the server will take the new presence. */
function syncPresence() {
    dirty = running !== null;
    if (!failures) {
        const next = sentAt + PRESENCE_MS * crowdPace();
        schedule(Math.max(0, next - deps.now()));
    }
}

function onFix() {
    showPlayers();
    const fix = currentFix();
    const sent = sentPresence?.location;
    if (fix ? !sent || distance(fix, sent) > MOVED_M : sent) syncPresence();
}

/** Watches the location only while it is to be shared and can be. */
function updateTracking() {
    const wanted =
        !!cleanup &&
        !!room.get() &&
        roomStatus.get().state !== "gone" &&
        !hider.get().enabled &&
        shareLocation.get();
    if (!wanted) stopSeekerLocation();
    else if (deps.isVisible()) watchSeekerLocation(onFix);
    else pauseSeekerLocation();
}

/** Switches the map to what the chosen role may see. */
function syncRole() {
    const session = room.get();
    const role = myRole();
    const old = session?.role ?? "seeker";
    if (!session || role === old) return;
    // Edits made in the old role first.
    const state = track(
        session.state,
        localRecords(session.state, old),
        deps.now(),
    );
    room.set({ ...session, state, role });
    // Hiders know nothing of what the seekers ignore
    if (role === "hider") {
        applying = true;
        try {
            questions.set(
                questions
                    .get()
                    .map((q) => (q.data.hidden ? ignore(q, false) : q)),
            );
        } finally {
            applying = false;
        }
    }
    const before = storeRecords();
    showRecords(before, { ...recordValues(state), area: before.area }, role);
}

function onPresenceChoice() {
    if (!room.get()) return;
    syncRole();
    updateTracking();
    showPlayers();
    const presence = myPresence(room.get()!);
    if (
        sentPresence &&
        (presence.role !== sentPresence.role ||
            (sentPresence.location && !presence.location))
    ) {
        syncPresence();
    }
}

/* Game */

/**
 * Says with a question or reply when it goes out, see `handshake.ts`. Call it
 * together with writing what is sent, so that both leave at once.
 */
export function markSending(what: Sent, key: number, of: number) {
    const session = room.get();
    if (!session) return;
    const other: Role = what === "ask" ? "hider" : "seeker";
    const alone = !players.get().some((p) => !p.isMe && p.role === other);
    const mark: SentMark = {
        key,
        of,
        at: Math.round(deps.now() + (session.state.clockOffset ?? 0)),
        ...(alone && { wait: 0 }),
    };
    sendings.set({
        ...sendings.get(),
        [`${what}-${key}`]: { what, key, of, since: Date.now() },
    });
    publishRecords({ [sentName(what, key)]: mark }, { soon: true });
    // Somebody just tapped: worth a try whatever the back-off says
    if (failures) schedule(0);
}

/** What waited for a connection goes out now, not when it was tapped. */
function stampSending(state: RoomState): RoomState {
    if (state.clockOffset === null) return state;
    const at = Math.round(deps.now() + state.clockOffset);
    const records = { ...state.records };
    for (const [key, record] of Object.entries(records)) {
        if (!key.startsWith(SENT) || !record.pending || !record.value) continue;
        records[key] = {
            ...record,
            value: { ...(record.value as SentMark), at },
        };
    }
    return { ...state, records };
}

/** Locks or unlocks a question for the hiders, and sends that soon. */
function setSubmitted(key: number, value: number | undefined) {
    const changed = updateQuestionData(key, {
        submittedAt: value,
        drag: value === undefined,
    });
    if (changed) {
        onLocalChange();
        urgent = dirty = running !== null;
        if (!failures) schedule(0);
    }
    return changed;
}

const ownStage = (key: number) => {
    const question = questions.get().find((q) => q.key === key);
    return room.get() && myRole() === "seeker" && question
        ? stageOf(question)
        : null;
};

/** Shows a draft to the hiders. Works offline, and is then sent later. */
export function submitQuestion(key: number): boolean {
    if (ownStage(key) !== "draft") return false;
    const offset = room.get()!.state.clockOffset ?? 0;
    const at = Math.round(deps.now() + offset);
    markSending("ask", key, at);
    return setSubmitted(key, at);
}

/** Makes a question a draft again, as long as it is not answered. */
export function takeBackQuestion(key: number): boolean {
    if (ownStage(key) !== "submitted") return false;
    const reply = `q:reply-${key}`;
    if (room.get()?.state.records[reply]) publish(reply, null);
    // An entered answer is about what was asked
    const entered = `q:entered-${key}`;
    if (room.get()?.state.records[entered]) publish(entered, null);
    return setSubmitted(key, undefined);
}

/**
 * For seekers who can't use the app: a hider asks their question for them.
 * It is submitted at once.
 */
export function askForSeekers(question: Question): boolean {
    const session = room.get();
    if (!session || myRole() !== "hider" || !seekersAbsent(session.state)) {
        return false;
    }
    if (stageOf(question) !== "draft") return false;
    const offset = session.state.clockOffset ?? 0;
    const record = toRecord({
        ...question,
        data: {
            ...question.data,
            submittedAt: Math.round(deps.now() + offset),
        },
    } as Question);
    publishRecords({ [QUESTION + question.key]: record }, { soon: true });
    const before = storeRecords();
    showRecords(
        before,
        { ...recordValues(room.get()!.state), area: before.area },
        "hider",
    );
    return true;
}

/**
 * The game as a phone of `role` takes it along when it leaves to play on by
 * itself: everything but the questions, which stay on the map, and what only
 * matters between phones. Answers held back stay held back until their time.
 */
export function gameRecordsFor(role: Role): Record<string, unknown> {
    const session = room.get();
    if (!session) return {};
    return Object.fromEntries(
        Object.entries(recordValues(session.state)).filter(([key, value]) => {
            if (!key.startsWith(QUESTION) || parseQuestion(key, value)) {
                return false;
            }
            if (key === PREPARED || key === ROUND || key === SOLO) return false;
            if (key === DISREGARDED || key.startsWith(IGNORED)) return false;
            // Kept by `lib/portraits.ts` itself
            if (key.startsWith(LOOK)) return false;
            // Nobody is left to agree to an open request
            if (key.startsWith("q:request-")) {
                return (value as { state?: string }).state !== "open";
            }
            // The seekers' plans are none of a hider's business
            return (
                role === "seeker" ||
                !/^q:(queue|wait-|pdraft-|travel-)/.test(key)
            );
        }),
    );
}

/**
 * A hider answered while a seeker changed something which leaves the question
 * as it was: the answer stays, whichever edit the server kept.
 */
function carryAnswers(
    session: RoomSession,
    local: RoomRecords,
    incoming: PlainEntry[],
    merged: RoomRecords,
) {
    for (const [key, record] of Object.entries(merged)) {
        if (!key.startsWith(QUESTION)) continue;
        const kept = parseQuestion(key, record);
        if (!kept || stageOf(kept) !== "submitted") continue;
        const candidates = incoming
            .filter((e) => e.key === key && e.clientId !== session.clientId)
            .map((e) => e.value);
        if (session.state.records[key]?.pending) candidates.push(local[key]);
        for (const candidate of candidates) {
            const answer = parseQuestion(key, candidate);
            if (
                answer &&
                stageOf(answer) === "answered" &&
                submittedAt(answer) === submittedAt(kept) &&
                questionHash(answer) === questionHash(kept)
            ) {
                merged[key] = normalize(key, withAnswer(record, candidate));
                break;
            }
        }
    }
}

/** What was hidden from this hider when news was last told. */
let toldCrowd: Crowd | null = null;

/** Tells about questions others submitted or answered. */
function announce(
    session: RoomSession,
    incoming: PlainEntry[],
    merged: { state: RoomState; records: RoomRecords },
) {
    const role = myRole();
    const { state, records } = merged;
    const hiddenBefore =
        toldCrowd ??
        (role === "hider" ? crowdOf(recordValues(session.state)) : new Map());
    const crowd = role === "hider" ? crowdOf(records) : new Map();
    toldCrowd = role === "hider" ? crowd : null;
    const changed = incoming
        .filter((e) => e.clientId !== session.clientId)
        .map((e) => e.key);
    // One which had to wait for another may be shown without a change to it
    const shown = [...hiddenBefore.keys()].map((key) => QUESTION + key);
    for (const key of new Set([...changed, ...shown])) {
        if (!key.startsWith(QUESTION)) continue;
        const now = parseQuestion(key, records[key]);
        if (!now || submittedAt(now) === undefined) continue;
        const before = parseQuestion(key, session.state.records[key]?.value);
        const was = before && stageOf(before);
        if (
            role === "hider" &&
            stageOf(now) === "submitted" &&
            !crowd.has(now.key) &&
            state.records[key].clientId !== session.clientId &&
            (!was || was === "draft" || hiddenBefore.has(now.key))
        ) {
            gameEvent.set({ type: "submitted", key: now.key });
        }
        if (
            role === "seeker" &&
            stageOf(now) === "answered" &&
            was &&
            was !== "answered"
        ) {
            gameEvent.set({ type: "answered", key: now.key });
        }
    }
}

/* Drafts, which seekers work on together; `drafting.ts` shows it */

export interface DraftNews {
    key: number;
    by: string;
    clientId: string;
    /** It was not there before. */
    added: boolean;
    /** Edits of this phone which theirs replaced. */
    lost: Record<string, unknown>;
}

/** Filled by `drafting.ts`; only ever called on a seeker's phone. */
export const draftHooks: {
    touch?: (touch: Touch) => void;
    changed?: (news: DraftNews) => void;
} = {};

/** When anyone last changed a draft. */
let draftTouchedAt = -Infinity;
/** This phone's own latest edits of drafts, by room key and field. */
const myEdits = new Map<string, Map<string, { value: unknown; at: number }>>();

const isDraftRecord = (key: string, value: unknown) =>
    isCombinable(key, value ?? null, null);
const dataOf = (value: unknown) =>
    (value as { data?: Record<string, unknown> } | null | undefined)?.data ??
    {};

/** Keeps what was edited between the two; whether it was only drafts. */
function noteEdits(before: RoomState, after: RoomState) {
    let onlyDrafts = true;
    for (const [key, { value }] of Object.entries(after.records)) {
        const old = before.records[key]?.value ?? null;
        if (before.records[key] === after.records[key]) continue;
        if (!isDraftRecord(key, value)) {
            onlyDrafts = false;
            continue;
        }
        draftTouchedAt = deps.now();
        const edits = myEdits.get(key) ?? new Map();
        const [was, is] = [dataOf(old), dataOf(value)];
        for (const field of new Set([
            ...Object.keys(was),
            ...Object.keys(is),
        ])) {
            if (same(was[field], is[field])) continue;
            for (const f of old ? groupOf(field) : []) {
                if (f in was || f in is) {
                    edits.set(f, { value: is[f], at: deps.now() });
                }
            }
        }
        myEdits.set(key, edits);
    }
    return onlyDrafts;
}

/** Tells `drafting.ts` what the other seekers did to the drafts. */
function tellDrafts(
    session: RoomSession,
    incoming: PlainEntry[],
    records: RoomRecords,
    replaced: Map<string, MergedQuestion>,
) {
    if (myRole() === "hider") return;
    const now = deps.now();
    const names = new Map(players.get().map((p) => [p.clientId, p.name]));
    const drawn = new Set(
        Object.entries(records)
            .filter(([key]) => key.startsWith("q:draw-"))
            .map(([, value]) => (value as { key: number }).key),
    );
    for (const { key, clientId } of incoming) {
        if (clientId === session.clientId || !key.startsWith(QUESTION)) {
            continue;
        }
        const after = records[key];
        const before = session.state.records[key]?.value ?? null;
        const isDraft = isDraftRecord(key, after);
        if (!isDraft && !isDraftRecord(key, before)) continue;
        draftTouchedAt = now;
        const lost: DraftNews["lost"] = {};
        const merge = replaced.get(key);
        for (const field of Object.keys(merge?.lost ?? {})) {
            if (merge!.lostBy[field] === "mine") {
                lost[field] = merge!.lost[field];
            }
        }
        const edits = myEdits.get(key);
        const data = dataOf(after);
        for (const [field, { value, at }] of edits ?? []) {
            if (after === undefined || same(data[field], value)) continue;
            edits!.delete(field);
            if (now - at > RECENT_EDIT_MS) continue;
            for (const f of groupOf(field)) {
                if (edits!.has(f)) lost[f] ??= edits!.get(f)!.value;
            }
            lost[field] ??= value;
        }
        if (data.endAtStart && !dataOf(before ?? undefined).endAtStart) {
            // The start was sent: an aim must not become the real end
            delete lost.latB;
            delete lost.lngB;
        }
        const id = Number(key.slice(QUESTION.length));
        draftHooks.changed?.({
            key: id,
            by: names.get(clientId) || "Another seeker",
            clientId,
            added: isDraft && before === null && !drawn.has(id),
            lost,
        });
    }
}

/* The live connection */

let live: { connection: Live; id: string } | null = null;
let liveState: LiveState = "off";
/** The highest revision heard of. */
let wantedRev = 0;

const closeLive = () => {
    live?.connection.close();
    live = null;
    liveState = "off";
    wantedRev = 0;
};

function updateLive() {
    const session = room.get();
    const wanted = !!cleanup && !!session && roomStatus.get().state !== "gone";
    const id = session ? `${session.id}/${session.clientId}` : "";
    if (live && (!wanted || live.id !== id)) closeLive();
    if (live || !wanted || !deps.openLive) return;
    const connection = deps.openLive({
        roomId: session.id,
        clientId: session.clientId,
        key: session.key,
        onRev: (rev) => {
            wantedRev = Math.max(wantedRev, rev);
            const known = room.get()?.state.rev ?? Infinity;
            // Else the sync under way looks when it is done
            if (rev > known && !running) schedule(0);
        },
        onTouch: (touch) => {
            // What seekers are drafting is not for the screen of a hider
            if (myRole() === "seeker") draftHooks.touch?.(touch);
        },
        onState: (state) => void (liveState = state),
    });
    live = { connection, id };
}

/** For `drafting.ts`. Never from a hider, and only about a draft. */
export function sendTouch(
    touch: Pick<Touch, "key" | "control"> & Partial<Touch>,
) {
    const session = room.get();
    if (!session || !live || ownStage(touch.key) !== "draft") return;
    live.connection.sendTouch({
        ...touch,
        name: session.name,
        at: Math.round(deps.now() + (session.state.clockOffset ?? 0)),
    });
}

/* Rounds */

/** Forgets what this phone knew about the last round. */
function clearRound() {
    applying = true;
    try {
        questions.set([]);
        disregardedStations.set([]);
        const { enabled } = hider.get();
        hider.set({ ...INITIAL_HIDER, enabled });
    } finally {
        applying = false;
    }
    roundCount.set(roundCount.get() + 1);
}

/**
 * Ends the round for everyone: no questions, answers, hiding place or endgame
 * station. The game area, the stations and the players stay.
 */
export function startNewRound() {
    syncRole();
    const session = room.get();
    if (!session) {
        clearRound();
        return;
    }
    const now = deps.now();
    const kept = Object.entries(
        localRecords(session.state, session.role ?? "seeker"),
    ).filter(([key]) => !key.startsWith(QUESTION) || isLasting(key));
    const at = Math.round(now + (session.state.clockOffset ?? 0));
    const state = track(
        session.state,
        { ...Object.fromEntries(kept), [ROUND]: { by: session.name, at } },
        now,
    );
    room.set({ ...session, state });
    clearRound();
    dirty = running !== null;
    if (!failures) schedule(0);
}

/** Whether another player started a new round since the last sync. */
function followRound(
    session: RoomSession,
    incoming: PlainEntry[],
    merged: RoomRecords,
) {
    const next = merged[ROUND] as { by?: unknown; at?: unknown } | undefined;
    const old = session.state.records[ROUND]?.value as typeof next | null;
    const theirs = incoming.some(
        (e) => e.key === ROUND && e.clientId !== session.clientId,
    );
    if (!theirs || !next || next.at === old?.at) return;
    clearRound();
    roundNews.set({ by: typeof next.by === "string" ? next.by : "" });
}

/** What another phone, or this one, last published with `publishPrepared`. */
export const sharedPrepared = (): unknown =>
    room.get()?.state.records[PREPARED]?.value ?? null;

/** Tells the room where to get the prepared game area. */
export const publishPrepared = (value: unknown) => publish(PREPARED, value);

const publish = (key: string, value: unknown) =>
    publishRecords({ [key]: value });

/**
 * Changes records which are not part of the map; null removes one. `soon` for
 * what the others wait for.
 */
export function publishRecords(
    records: Record<string, unknown>,
    { soon = false }: { soon?: boolean } = {},
) {
    const session = room.get();
    if (!session) return;
    const local = localRecords(session.state, session.role ?? "seeker");
    const state = track(session.state, { ...local, ...records }, deps.now());
    room.set({ ...session, state });
    dirty = running !== null;
    if (soon) urgent = dirty;
    if (!failures) schedule(soon ? 0 : DEBOUNCE_MS);
    else retrySoon();
}

async function exchange(
    session: RoomSession,
    cryptoKey: CryptoKey,
    sent: PlainEntry[],
) {
    const presence = myPresence(session);
    const response: SyncResponse = await deps.api.syncRoom(session.id, {
        clientId: session.clientId,
        name: await encryptJson(cryptoKey, presence),
        since: session.state.rev,
        changes: await encryptEntries(cryptoKey, sent),
    });

    let unreadable = 0;
    const changes: PlainEntry[] = [];
    for (const { blob, ...entry } of response.changes) {
        try {
            const value =
                blob === null ? null : await decryptJson(cryptoKey, blob);
            changes.push({
                ...entry,
                value: value && (normalize(entry.key, value) ?? value),
            });
        } catch {
            unreadable++;
        }
    }
    const others = await Promise.all(
        response.clients.map(async ({ clientId, name, seenAt }) => ({
            ...parsePresence(
                await decryptJson(cryptoKey, name).catch(() => null),
            ),
            clientId,
            seenAt,
            isMe: clientId === session.clientId,
        })),
    );
    const clients = others.map(({ clientId, name, seenAt }) => ({
        clientId,
        name,
        seenAt,
    }));
    const plain: PlainResponse = {
        now: response.now,
        rev: response.rev,
        changes,
    };
    return { plain, clients, others, presence, unreadable };
}

/* The loop */

let timer: unknown = null;
let timerDue = 0;
let failures = 0;
let running: Promise<void> | null = null;
let cleanup: (() => void)[] | null = null;
/** A local change arrived while a sync was under way. */
let dirty = false;
/** The others wait for it. */
let urgent = false;

const cancelTimer = () => {
    if (timer !== null) deps.clearTimeout(timer);
    timer = null;
};

/** Plans the next sync; a sooner one already planned stays. */
function schedule(delay: number, { replace = false } = {}) {
    if (!cleanup || !room.get() || roomStatus.get().state === "gone") return;
    const due = deps.now() + delay;
    if (timer !== null && !replace && timerDue <= due) return;
    cancelTimer();
    timerDue = due;
    timer = deps.setTimeout(() => {
        timer = null;
        void syncNow();
    }, delay);
}

/** While failing: what is new does not wait out a long back-off. */
function retrySoon() {
    const session = room.get();
    if (!failures || !session || !deps.isVisible()) return;
    if (outgoingChanges(session.state).length) schedule(UNSENT_BACKOFF_MS);
}

/** So many phones look as often as they like. */
const SMALL_GROUP = 10;

/**
 * How much slower the phones of a large group look, so that 15 of them cost the
 * server hardly more than 10. Only with a live connection, which tells of every
 * change at once: what comes later then is where the seekers are.
 */
export const crowdPace = () =>
    liveState === "open" ? Math.max(1, players.get().length / SMALL_GROUP) : 1;

/** How long to wait after a sync. Hiders follow the seekers most closely. */
function pollDelay(role: Role) {
    const now = deps.now() + (room.get()?.state.clockOffset ?? 0);
    const following = players
        .get()
        .some(
            ({ isMe, location }) =>
                !isMe && location && now - location.at < LOCATION_FRESH_MS,
        );
    if (
        role === "seeker" &&
        liveState !== "open" &&
        deps.now() - draftTouchedAt < DRAFT_BUSY_MS
    ) {
        return DRAFT_POLL_MS;
    }
    if (liveState !== "open" && Object.keys(sendings.get()).length) {
        return HANDSHAKE_POLL_MS;
    }
    const pace = crowdPace();
    if (following) {
        return pace * (role === "hider" ? FOLLOW_POLL_MS : BUSY_POLL_MS);
    }
    return pace * (deps.now() - changedAt < BUSY_MS ? BUSY_POLL_MS : POLL_MS);
}

/** Combines edits made at the same time; `replaced` gets what was lost. */
const mergeInto =
    (replaced: Map<string, MergedQuestion>): Merge =>
    (key, base, mine, theirs, options) => {
        if (key === RULES || key.startsWith(CURSE)) {
            const combine = key === RULES ? mergeSettings : mergeCurse;
            return mine && theirs
                ? combine(base, mine as any, theirs as any, options)
                : undefined;
        }
        // The first one counts, as with a question two phones sent at once
        if (key.startsWith(PHOTO_ASK) || key.startsWith(QUEUED)) {
            return theirs ?? undefined;
        }
        if (isMark(key)) return mergeMarks(mine, theirs);
        if (key.startsWith(RESUMED)) {
            const [a, b] = [mine, theirs] as (Resumed | null)[];
            // An undo, or another question under this key: the later one
            if (!a || !b || a.asked !== b.asked) return undefined;
            return a.at < b.at ? a : b;
        }
        if (key.startsWith(RESUME_NOTE)) {
            const [a, b] = [mine, theirs] as ({ at: number } | null)[];
            if (!a || !b) return undefined;
            return a.at < b.at ? a : b;
        }
        if (key.startsWith(LOOK)) {
            // By when it was chosen, as one from another room is sent later
            const [a, b] = [mine, theirs] as ({ at: number } | null)[];
            if (!a || !b) return undefined;
            return a.at > b.at ? a : b;
        }
        const result = mergeQuestion(base, mine, theirs, options);
        const value = result && normalize(key, result.value);
        if (!value) return undefined;
        replaced.set(key, result);
        return value;
    };

async function syncOnce() {
    syncRole();
    const session = room.get();
    if (!session || roomStatus.get().state === "gone") return;
    const mine = generation;
    cancelTimer();
    if (roomStatus.get().state !== "live") {
        roomStatus.set({ ...roomStatus.get(), state: "syncing" });
    }

    try {
        const cryptoKey = await importKey(session.key);
        const current = room.get();
        if (mine !== generation || !current) return;
        const tracked = stampSending(
            track(
                current.state,
                localRecords(current.state, current.role ?? "seeker"),
                deps.now(),
            ),
        );
        const sent = outgoingChanges(tracked);
        const state = markSent(tracked, sent);
        room.set({ ...current, state });
        const { plain, clients, others, presence } = await exchange(
            { ...current, state },
            cryptoKey,
            sent,
        );

        const latest = room.get();
        if (mine !== generation || !latest) return;
        // The role may have been switched while waiting.
        syncRole();
        const now = room.get()!;
        const role = now.role ?? "seeker";
        const local = localRecords(now.state, role);
        // Got there before, though no answer said so: that time counts
        for (const { key, clientId, value } of plain.changes) {
            if (!key.startsWith(SENT) || clientId !== now.clientId) continue;
            const mine = local[key] as SentMark | undefined;
            if (mine && mine.of === (value as SentMark | null)?.of) {
                local[key] = value;
            }
        }
        const replaced = new Map<string, MergedQuestion>();
        const merged = applyResponse(
            now.state,
            local,
            sent,
            plain,
            deps.now(),
            { combinable, merge: mergeInto(replaced) },
        );
        carryAnswers(now, local, plain.changes, merged.records);
        room.set({ ...now, state: merged.state });
        followRound(now, plain.changes, merged.records);
        showRecords(storeRecords(), merged.records, role);
        failures = 0;
        sentPresence = presence;
        sentAt = deps.now();
        if (sent.length || plain.changes.length) changedAt = sentAt;
        roomStatus.set({ state: "live", lastSyncAt: sentAt, clients });
        showPlayers(others, plain.now);
        announce(now, plain.changes, merged);
        tellDrafts(now, plain.changes, merged.records, replaced);
        // Picks up an answer which was carried over.
        onLocalChange();

        // The first response only measures the clock; send right after it.
        const unsent =
            current.state.clockOffset === null &&
            outgoingChanges(merged.state).length > 0;
        if (deps.isVisible()) {
            schedule(unsent ? DEBOUNCE_MS : pollDelay(role));
            // Combined with what others did: they are waiting for the result
            const combined = plain.changes.some(
                (e) =>
                    e.clientId !== now.clientId &&
                    merged.state.records[e.key].pending,
            );
            if (combined || wantedRev > merged.state.rev) schedule(0);
        }
        updateLive();
    } catch (error) {
        if (mine !== generation) return;
        if (error instanceof ShareNotFoundError) {
            cancelTimer();
            roomStatus.set({ ...roomStatus.get(), state: "gone", clients: [] });
            closeLive();
            updateTracking();
            return;
        }
        roomStatus.set({ ...roomStatus.get(), state: "offline" });
        showPlayers();
        failures++;
        if (deps.isVisible()) {
            const latest = room.get();
            const unsent = latest && outgoingChanges(latest.state).length;
            const most = unsent ? UNSENT_BACKOFF_MS : MAX_BACKOFF_MS;
            schedule(Math.min(POLL_MS * 2 ** (failures - 1), most), {
                replace: true,
            });
        }
    }
}

/** Syncs once now, or waits for the sync already under way. */
export function syncNow(): Promise<void> {
    if (running) return running;
    dirty = false;
    urgent = false;
    const run: Promise<void> = syncOnce().finally(() => {
        // Not ours any more after leaving the room.
        if (running !== run) return;
        running = null;
        if (dirty && !failures) {
            schedule(
                urgent
                    ? 0
                    : liveState === "open"
                      ? LIVE_DEBOUNCE_MS
                      : DEBOUNCE_MS,
            );
        }
    });
    running = run;
    return run;
}

function onLocalChange() {
    if (applying || !room.get()) return;
    syncRole();
    const session = room.get()!;
    const role = session.role ?? "seeker";
    // Stamps the edit with the time it was made, also while offline.
    const local = localRecords(session.state, role);
    const state = track(session.state, local, deps.now());
    const changed = Object.entries(state.records).some(
        ([key, record]) => session.state.records[key] !== record,
    );
    if (changed) room.set({ ...session, state });
    // Puts back what a hider must not change.
    if (role === "hider") {
        const before = storeRecords();
        showRecords(before, { ...local, area: before.area }, role);
    }
    if (!changed) return;
    const fast = noteEdits(session.state, state) && liveState === "open";
    dirty = true;
    // While failing, the backoff decides when to try again.
    if (!failures) {
        schedule(fast ? LIVE_DEBOUNCE_MS : DEBOUNCE_MS, { replace: true });
    } else retrySoon();
}

export function startRoomLoop() {
    if (cleanup) return;
    const wake = () => {
        failures = 0;
        schedule(0, { replace: true });
    };
    cleanup = [
        ...[
            questions,
            triggerLocalRefresh,
            mapGeoLocation,
            additionalMapGeoLocations,
            polyGeoJSON,
            hidingRadius,
            hidingRadiusUnits,
            displayHidingZonesOptions,
            useCustomStations,
            customStations,
            includeDefaultStations,
            disabledStations,
            disregardedStations,
        ].map((store) =>
            (store as { listen: (run: () => void) => () => void }).listen(
                onLocalChange,
            ),
        ),
        hider.listen((value, old) => {
            if (value.enabled !== old?.enabled) onPresenceChoice();
        }),
        shareLocation.listen(onPresenceChoice),
        // The others see whether it is GPS
        noGps.listen(() => {
            showPlayers();
            syncPresence();
        }),
        deps.onVisibilityChange(() => {
            updateTracking();
            if (deps.isVisible()) wake();
            else cancelTimer();
        }),
        deps.onOnline(wake),
    ];
    onLocalChange();
    updateTracking();
    updateLive();
    showPlayers();
    if (deps.isVisible()) schedule(0, { replace: true });
}

export function stopRoomLoop() {
    cancelTimer();
    cleanup?.forEach((remove) => remove());
    cleanup = null;
    failures = 0;
    updateTracking();
    closeLive();
}

/* Membership */

const newClientId = () =>
    toBase64Url(crypto.getRandomValues(new Uint8Array(12)));

function reset() {
    generation++;
    running = null;
    failures = 0;
    dirty = false;
    urgent = false;
    sendings.set({});
    sentPresence = null;
    sentAt = 0;
    changedAt = -Infinity;
    draftTouchedAt = -Infinity;
    myEdits.clear();
    toldCrowd = null;
    closeLive();
    cancelTimer();
}

/** Tells the room to stop showing where this phone was. */
function sayGoodbye(session: RoomSession) {
    const { api, now, setTimeout } = deps;
    const send = async () => {
        const presence = buildPresence(
            session.name,
            session.role === "hider",
            false,
            null,
            null,
        );
        await api.syncRoom(session.id, {
            clientId: session.clientId,
            name: await encryptJson(await importKey(session.key), presence),
            since: session.state.rev,
            changes: [],
        });
    };
    setTimeout(
        () => void send().catch(() => {}),
        Math.max(0, sentAt + PRESENCE_MS - now()),
    );
}

/** Keeps the map as it is. */
export function leaveRoom() {
    const session = room.get();
    if (session && sentPresence?.location) sayGoodbye(session);
    reset();
    room.set(null);
    roomStatus.set(OFF);
    stopSeekerLocation();
    players.set([]);
}

// Opening another map must not push it into the room.
onMapReplace(() => {
    if (room.get()) leaveRoom();
});

/** Creates a room holding the current map. */
export async function startRoom(
    name: string,
): Promise<{ id: string; key: string }> {
    const { id, key } = await deps.api.createRoom();
    leaveRoom();
    displayHidingZones.set(true);
    const clientId = newClientId();
    lastMembership.set({ id, clientId });
    // A new room has no hiders yet, so nothing unanswered counts as submitted.
    questions.get().forEach((question, i) => {
        if (stageOf(question) === "submitted") {
            updateQuestionData(question.key, {
                submittedAt: undefined,
                drag: true,
            });
        } else if (
            stageOf(question) === "answered" &&
            submittedAt(question) === undefined
        ) {
            // Asked before the room: in this order, before all asked in it
            updateQuestionData(question.key, {
                submittedAt: i + 1,
                drag: false,
            });
        }
    });
    const empty = createRoomState(clientId);
    room.set({
        id,
        key,
        clientId,
        name,
        // Everything, also the drafts of a hider.
        state: track(empty, localRecords(empty, "seeker"), deps.now()),
        joinedAt: deps.now(),
        role: "seeker",
    });
    syncRole();
    updateTracking();
    showPlayers();
    roomStarted.set(roomStarted.get() + 1);
    // Once for the clock offset, once to upload.
    await syncNow();
    if (roomStatus.get().state === "live") await syncNow();
    return { id, key };
}

/**
 * Replaces the current map with the room's (`undoReplace` restores it).
 * Rejects, changing nothing, if the room can't be reached or read.
 */
export async function joinRoom(id: string, key: string, name: string) {
    if (room.get()?.id === id && roomStatus.get().state !== "gone") return;
    const cryptoKey = await importKey(key);
    const last = lastMembership.get();
    const clientId = last?.id === id ? last.clientId : newClientId();
    const role = myRole();
    const session: RoomSession = {
        id,
        key,
        clientId,
        name,
        state: createRoomState(clientId),
        joinedAt: deps.now(),
        role,
    };
    const { plain, clients, others, presence, unreadable } = await exchange(
        session,
        cryptoKey,
        [],
    );
    if (unreadable && !plain.changes.length) {
        throw new Error("Invalid room key");
    }
    const merged = applyResponse(session.state, {}, [], plain, deps.now());

    const crowd =
        role === "hider" ? crowdedOut(merged.records, plain.now) : new Map();
    const own = readMapState();
    const parsed = parseArea(merged.records.area);
    const list = Object.entries(merged.records)
        .filter(([k]) => k.startsWith(QUESTION))
        .map(([k, value]) => parseQuestion(k, value))
        .filter(
            (q): q is Question =>
                q !== null && visibleTo(role, q) && !crowd.has(q.key),
        )
        .map(lock)
        .map((q) =>
            role === "seeker" && merged.records[IGNORED + q.key] === true
                ? ignore(q, true)
                : q,
        );

    replaceMap({
        ...own,
        ...(parsed ?? {}),
        questions: list,
        // Presets and overlay are not part of a room.
        presets: [],
        disregarded:
            (role === "seeker" &&
                parseDisregarded(merged.records[DISREGARDED])) ||
            [],
    });
    reset();
    // The stations are what the game is about
    displayHidingZones.set(true);
    lastMembership.set({ id, clientId });
    room.set({ ...session, state: merged.state });
    sentPresence = presence;
    sentAt = deps.now();
    roomStatus.set({ state: "live", lastSyncAt: sentAt, clients });
    showPlayers(others, plain.now);
    onLocalChange();
    updateTracking();
    updateLive();
    schedule(pollDelay(role));
}
