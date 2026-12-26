/** Keeps the map in step with a live room. No React. */
import { persistentAtom } from "@nanostores/persistent";
import { atom } from "nanostores";

import {
    additionalMapGeoLocations,
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoLocation,
    polyGeoJSON,
    questions,
    triggerLocalRefresh,
    useCustomStations,
} from "@/lib/context";
import { type Question, questionSchema } from "@/maps/schema";

import { createRoom, ShareNotFoundError, syncRoom } from "./api";
import {
    decryptJson,
    encryptEntries,
    encryptJson,
    importKey,
    toBase64Url,
} from "./crypto";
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
import type { SyncResponse } from "./types";

export interface RoomSession {
    id: string;
    key: string;
    clientId: string;
    name: string;
    state: RoomState;
    joinedAt: number;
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
const MAX_BACKOFF_MS = 60_000;
const DEBOUNCE_MS = 1000;
const QUESTION = "q:";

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

/** The normal form of a remote record, or null when it is unusable. */
const normalize = (key: string, value: unknown): unknown => {
    if (key === "area") {
        const parsed = parseArea(value);
        return parsed && JSON.parse(JSON.stringify(parsed));
    }
    const question = parseQuestion(key, value);
    return question && toRecord(question);
};

/**
 * The records on this phone. A record the room holds in a form this phone
 * can't use is passed through, so that it is neither deleted nor overwritten.
 */
function localRecords(state: RoomState): RoomRecords {
    const records: RoomRecords = {};
    // In the same normal form as remote records, or they would echo forever.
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
    for (const [key, record] of Object.entries(state.records)) {
        if (record.value !== null && !normalize(key, record.value)) {
            records[key] = record.value;
        }
    }
    return records;
}

let applying = false;
/** Changes whenever the room does, so that late responses are dropped. */
let generation = 0;

/** Puts the merged records into the stores. `before` is what they held. */
function showRecords(before: RoomRecords, after: RoomRecords) {
    const changed = (key: string) => !sameJson(before[key], after[key]);
    applying = true;
    try {
        if (changed("area")) {
            const parsed = parseArea(after.area);
            if (parsed) {
                applyGameArea(parsed.area);
                applyStations(parsed.stations);
            }
        }

        const current = questions.get();
        const next: Question[] = [];
        let modified = false;
        const present = new Set<string>();
        for (const question of current) {
            const key = QUESTION + question.key;
            present.add(key);
            if (!changed(key)) {
                next.push(question);
                continue;
            }
            if (after[key] === undefined) {
                modified = true;
                continue;
            }
            const remote = parseQuestion(key, after[key]);
            if (!remote) {
                next.push(question);
                continue;
            }
            const { collapsed, hidden, drag } = question.data as any;
            Object.assign(remote.data, { collapsed, hidden, drag });
            next.push(remote);
            modified = true;
        }
        for (const [key, value] of Object.entries(after)) {
            if (!key.startsWith(QUESTION) || present.has(key)) continue;
            const remote = parseQuestion(key, value);
            if (remote) {
                next.push(remote);
                modified = true;
            }
        }
        if (modified) questions.set(next);
    } finally {
        applying = false;
    }
}

async function exchange(
    session: RoomSession,
    cryptoKey: CryptoKey,
    sent: PlainEntry[],
) {
    const response: SyncResponse = await deps.api.syncRoom(session.id, {
        clientId: session.clientId,
        name: await encryptJson(cryptoKey, session.name),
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
    const clients = await Promise.all(
        response.clients.map(async (client) => ({
            ...client,
            name: await decryptJson<string>(cryptoKey, client.name).catch(
                () => "",
            ),
        })),
    );
    const plain: PlainResponse = {
        now: response.now,
        rev: response.rev,
        changes,
    };
    return { plain, clients, unreadable };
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

async function syncOnce() {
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
            localRecords(current.state),
            deps.now(),
        );
        room.set({ ...current, state });
        const sent = outgoingChanges(state);
        const { plain, clients } = await exchange(
            { ...current, state },
            cryptoKey,
            sent,
        );

        const latest = room.get();
        if (mine !== generation || !latest) return;
        const local = localRecords(latest.state);
        const merged = applyResponse(
            latest.state,
            local,
            sent,
            plain,
            deps.now(),
        );
        room.set({ ...latest, state: merged.state });
        showRecords(local, merged.records);
        failures = 0;
        roomStatus.set({ state: "live", lastSyncAt: deps.now(), clients });

        // The first response only measures the clock; send right after it.
        const unsent =
            current.state.clockOffset === null &&
            outgoingChanges(merged.state).length > 0;
        if (deps.isVisible()) {
            schedule(unsent ? DEBOUNCE_MS : POLL_MS);
        }
    } catch (error) {
        if (mine !== generation) return;
        if (error instanceof ShareNotFoundError) {
            cancelTimer();
            roomStatus.set({ ...roomStatus.get(), state: "gone", clients: [] });
            return;
        }
        roomStatus.set({ ...roomStatus.get(), state: "offline" });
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
    const session = room.get();
    if (applying || !session) return;
    // Stamps the edit with the time it was made, also while offline.
    const state = trackLocal(
        session.state,
        localRecords(session.state),
        deps.now(),
    );
    const changed = Object.entries(state.records).some(
        ([key, record]) => session.state.records[key] !== record,
    );
    if (!changed) return;
    room.set({ ...session, state });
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
        ].map((store) =>
            (store as { listen: (run: () => void) => () => void }).listen(
                onLocalChange,
            ),
        ),
        deps.onVisibilityChange(() => {
            if (deps.isVisible()) wake();
            else cancelTimer();
        }),
        deps.onOnline(wake),
    ];
    onLocalChange();
    if (deps.isVisible()) schedule(0, { replace: true });
}

export function stopRoomLoop() {
    cancelTimer();
    cleanup?.forEach((remove) => remove());
    cleanup = null;
    failures = 0;
}

/* Membership */

const newClientId = () =>
    toBase64Url(crypto.getRandomValues(new Uint8Array(12)));

function reset() {
    generation++;
    running = null;
    failures = 0;
    cancelTimer();
}

/** Keeps the map as it is. */
export function leaveRoom() {
    reset();
    room.set(null);
    roomStatus.set(OFF);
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
    const clientId = newClientId();
    const empty = createRoomState(clientId);
    room.set({
        id,
        key,
        clientId,
        name,
        state: trackLocal(empty, localRecords(empty), deps.now()),
        joinedAt: deps.now(),
    });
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
    const clientId = newClientId();
    const session: RoomSession = {
        id,
        key,
        clientId,
        name,
        state: createRoomState(clientId),
        joinedAt: deps.now(),
    };
    const { plain, clients, unreadable } = await exchange(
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
        .filter((q): q is Question => q !== null);

    replaceMap({
        ...own,
        ...(parsed ?? {}),
        questions: list,
        // Presets and overlay are not part of a room.
        presets: [],
    });
    reset();
    room.set({ ...session, state: merged.state });
    roomStatus.set({ state: "live", lastSyncAt: deps.now(), clients });
    onLocalChange();
    schedule(POLL_MS);
}
