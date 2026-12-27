/** Keeps the map in step with a live room. No React. */
import { persistentAtom } from "@nanostores/persistent";
import { atom, computed } from "nanostores";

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
import { hider, type HiderBasis, INITIAL_HIDER } from "@/lib/hider";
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
    applyResponse,
    createRoomState,
    outgoingChanges,
    type PlainEntry,
    type PlainResponse,
    type RoomRecords,
    type RoomState,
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
};

let deps = defaultDeps;

export const setRoomDeps = (overrides: Partial<RoomDeps>) => {
    deps = { ...defaultDeps, ...overrides };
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
const QUESTION = "q:";
/*
 * Besides questions. Their keys start like those of questions because the
 * server accepts no others; older versions pass them on untouched.
 */
/** Where to get the prepared game area; see `roomPrepare.ts`. */
const PREPARED = "q:prepared";
/** The seekers' list; kept from hiders like drafts are. */
const DISREGARDED = "q:disregarded";
/** When the current round began, and who started it. */
const ROUND = "q:round";
/** One per side; only written when a player chooses to share theirs. */
const ZONE_KEYS: Record<Role, string> = {
    seeker: "q:zone-seeker",
    hider: "q:zone-hider",
};
/** All a hider may change about a question. */
const ANSWER_FIELDS = [
    "answered",
    "within",
    "warmer",
    "same",
    "lengthComparison",
    "hiderCloser",
];

const myRole = (): Role => (hider.get().enabled ? "hider" : "seeker");

/** A question as it is synced: without what each phone decides for itself. */
const toRecord = (question: Question) => {
    const data: any = { ...question.data };
    delete data.collapsed;
    delete data.hidden;
    delete data.drag;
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
    }
    const disregarded = disregardedStations.get();
    if (disregarded.length) add(DISREGARDED, disregarded);
    return records;
}

const isVisibleRecord = (role: Role, key: string, value: unknown) => {
    const question = parseQuestion(key, value);
    return !!question && visibleTo(role, question);
};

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
    for (const [key, { value }] of Object.entries(state.records)) {
        if (value === null) continue;
        if (!normalize(key, value)) {
            records[key] = value;
        } else if (role === "hider" && key.startsWith(QUESTION)) {
            records[key] =
                own[key] && isVisibleRecord(role, key, value)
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

        const visible = (key: string) => {
            const value = after[key];
            if (role === "seeker" || value === undefined) return value;
            return isVisibleRecord(role, key, value) ? value : undefined;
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
            const { collapsed, hidden, drag } = question.data as any;
            Object.assign(remote.data, { collapsed, hidden, drag });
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
    if (!failures) schedule(Math.max(0, sentAt + PRESENCE_MS - deps.now()));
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
    const state = trackLocal(
        session.state,
        localRecords(session.state, old),
        deps.now(),
    );
    room.set({ ...session, state, role });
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

/** Locks or unlocks a question for the hiders, and sends that soon. */
function setSubmitted(key: number, value: number | undefined) {
    const changed = updateQuestionData(key, {
        submittedAt: value,
        drag: value === undefined,
    });
    if (changed) {
        onLocalChange();
        dirty = running !== null;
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
    return setSubmitted(key, Math.round(deps.now() + offset));
}

/** Makes a question a draft again, as long as it is not answered. */
export function takeBackQuestion(key: number): boolean {
    if (ownStage(key) !== "submitted") return false;
    return setSubmitted(key, undefined);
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

/** Tells about questions others submitted or answered. */
function announce(
    session: RoomSession,
    incoming: PlainEntry[],
    merged: RoomRecords,
) {
    const role = myRole();
    for (const entry of incoming) {
        const { key } = entry;
        if (entry.clientId === session.clientId || !key.startsWith(QUESTION)) {
            continue;
        }
        const now = parseQuestion(key, merged[key]);
        if (!now || submittedAt(now) === undefined) continue;
        const before = parseQuestion(key, session.state.records[key]?.value);
        const was = before && stageOf(before);
        if (
            role === "hider" &&
            stageOf(now) === "submitted" &&
            (!was || was === "draft")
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
 * Ends the round for everyone: no questions, answers, hiding place or shared
 * endgame maps. The game area, the stations and the players stay.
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
    ).filter(([key]) => !key.startsWith(QUESTION) || key === PREPARED);
    const at = Math.round(now + (session.state.clockOffset ?? 0));
    const state = trackLocal(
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

/** An endgame map one side shows the other. Never holds the hider's spot. */
export interface SharedZone {
    station: { id: string; name: string };
    /** The one location meant; null for all locations of the station. */
    stop: { id: string; lat: number; lng: number; detail?: string } | null;
    /** What each answer is counted from, by question key. */
    basis: Record<number, HiderBasis>;
    /** Name of the player who shared it. */
    by: string;
    /** Server milliseconds. */
    at: number;
}

const parseZone = (value: any): SharedZone | null => {
    const { station, stop, basis, by, at } = value ?? {};
    if (typeof station?.id !== "string" || typeof station.name !== "string") {
        return null;
    }
    const placed =
        typeof stop?.id === "string" &&
        Number.isFinite(stop.lat) &&
        Number.isFinite(stop.lng);
    return {
        station: { id: station.id, name: station.name },
        stop: placed
            ? {
                  id: stop.id,
                  lat: stop.lat,
                  lng: stop.lng,
                  ...(typeof stop.detail === "string" && {
                      detail: stop.detail,
                  }),
              }
            : null,
        basis: Object.fromEntries(
            Object.entries(basis ?? {}).filter(
                ([, x]) => x === "station" || x === "spot",
            ),
        ) as SharedZone["basis"],
        by: typeof by === "string" ? by : "",
        at: Number.isFinite(at) ? at : 0,
    };
};

let zones: { text: string; value: Record<Role, SharedZone | null> } = {
    text: "",
    value: { seeker: null, hider: null },
};
/** The endgame maps shared in this room, by side. */
export const sharedZones = computed(room, (session) => {
    const read = (role: Role) =>
        parseZone(session?.state.records[ZONE_KEYS[role]]?.value);
    const value = { seeker: read("seeker"), hider: read("hider") };
    const text = JSON.stringify(value);
    // The room changes with every sync, these hardly ever
    if (text !== zones.text) zones = { text, value };
    return zones.value;
});

/** Shows my side's endgame map to the room; null takes it back. */
export function shareZone(zone: Omit<SharedZone, "by" | "at"> | null) {
    const session = room.get();
    if (!session) return;
    publish(
        ZONE_KEYS[myRole()],
        zone && {
            station: { id: zone.station.id, name: zone.station.name },
            stop: zone.stop,
            basis: zone.basis,
            by: session.name,
            at: Math.round(deps.now() + (session.state.clockOffset ?? 0)),
        },
    );
}

/** What another phone, or this one, last published with `publishPrepared`. */
export const sharedPrepared = (): unknown =>
    room.get()?.state.records[PREPARED]?.value ?? null;

/** Tells the room where to get the prepared game area. */
export const publishPrepared = (value: unknown) => publish(PREPARED, value);

/** Changes a record which is not part of the map. */
function publish(key: string, value: unknown) {
    const session = room.get();
    if (!session) return;
    const local = localRecords(session.state, session.role ?? "seeker");
    const state = trackLocal(
        session.state,
        { ...local, [key]: value },
        deps.now(),
    );
    room.set({ ...session, state });
    dirty = running !== null;
    if (!failures) schedule(DEBOUNCE_MS);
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

/** How long to wait after a sync. Hiders follow the seekers most closely. */
function pollDelay(role: Role) {
    const now = deps.now() + (room.get()?.state.clockOffset ?? 0);
    const following = players
        .get()
        .some(
            ({ isMe, location }) =>
                !isMe && location && now - location.at < LOCATION_FRESH_MS,
        );
    if (following) return role === "hider" ? FOLLOW_POLL_MS : BUSY_POLL_MS;
    return deps.now() - changedAt < BUSY_MS ? BUSY_POLL_MS : POLL_MS;
}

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
        const state = trackLocal(
            current.state,
            localRecords(current.state, current.role ?? "seeker"),
            deps.now(),
        );
        room.set({ ...current, state });
        const sent = outgoingChanges(state);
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
        const merged = applyResponse(now.state, local, sent, plain, deps.now());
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
        announce(now, plain.changes, merged.records);
        // Picks up an answer which was carried over.
        onLocalChange();

        // The first response only measures the clock; send right after it.
        const unsent =
            current.state.clockOffset === null &&
            outgoingChanges(merged.state).length > 0;
        if (deps.isVisible()) {
            schedule(unsent ? DEBOUNCE_MS : pollDelay(role));
        }
    } catch (error) {
        if (mine !== generation) return;
        if (error instanceof ShareNotFoundError) {
            cancelTimer();
            roomStatus.set({ ...roomStatus.get(), state: "gone", clients: [] });
            updateTracking();
            return;
        }
        roomStatus.set({ ...roomStatus.get(), state: "offline" });
        showPlayers();
        failures++;
        if (deps.isVisible()) {
            schedule(Math.min(POLL_MS * 2 ** (failures - 1), MAX_BACKOFF_MS), {
                replace: true,
            });
        }
    }
}

/** Syncs once now, or waits for the sync already under way. */
export function syncNow(): Promise<void> {
    if (running) return running;
    dirty = false;
    const run: Promise<void> = syncOnce().finally(() => {
        // Not ours any more after leaving the room.
        if (running !== run) return;
        running = null;
        if (dirty && !failures) schedule(DEBOUNCE_MS);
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
    const state = trackLocal(session.state, local, deps.now());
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
    dirty = true;
    // While failing, the backoff decides when to try again.
    if (!failures) schedule(DEBOUNCE_MS, { replace: true });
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
        deps.onVisibilityChange(() => {
            updateTracking();
            if (deps.isVisible()) wake();
            else cancelTimer();
        }),
        deps.onOnline(wake),
    ];
    onLocalChange();
    updateTracking();
    showPlayers();
    if (deps.isVisible()) schedule(0, { replace: true });
}

export function stopRoomLoop() {
    cancelTimer();
    cleanup?.forEach((remove) => remove());
    cleanup = null;
    failures = 0;
    updateTracking();
}

/* Membership */

const newClientId = () =>
    toBase64Url(crypto.getRandomValues(new Uint8Array(12)));

function reset() {
    generation++;
    running = null;
    failures = 0;
    dirty = false;
    sentPresence = null;
    sentAt = 0;
    changedAt = -Infinity;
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
    for (const question of questions.get()) {
        if (stageOf(question) === "submitted") {
            updateQuestionData(question.key, {
                submittedAt: undefined,
                drag: true,
            });
        }
    }
    const empty = createRoomState(clientId);
    room.set({
        id,
        key,
        clientId,
        name,
        // Everything, also the drafts of a hider.
        state: trackLocal(empty, localRecords(empty, "seeker"), deps.now()),
        joinedAt: deps.now(),
        role: "seeker",
    });
    syncRole();
    updateTracking();
    showPlayers();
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

    const own = readMapState();
    const parsed = parseArea(merged.records.area);
    const list = Object.entries(merged.records)
        .filter(([k]) => k.startsWith(QUESTION))
        .map(([k, value]) => parseQuestion(k, value))
        .filter((q): q is Question => q !== null && visibleTo(role, q))
        .map(lock);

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
    schedule(pollDelay(role));
}
