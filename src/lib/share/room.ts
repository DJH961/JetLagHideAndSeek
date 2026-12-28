/**
 * Merge logic for live rooms. Pure: every function returns new objects, and
 * the current time is always passed in.
 *
 * Use, one sync at a time:
 *  1. `trackLocal` after every local change (also while offline), so that the
 *     edit is stamped with the time it was made.
 *  2. `outgoingChanges` -> `markSent` -> `encryptEntries` -> `syncRoom` with
 *     `since: rev`.
 *  3. `decryptResponse` -> `applyResponse`, then show the returned records.
 * Persist the `RoomState` together with the records. The first sync sends
 * nothing: it measures the clock offset. To join a room without overwriting
 * it, pass `{}` as the local records of that first sync.
 *
 * Normally the newest edit of a record wins as a whole. Records for which
 * `trackLocal` is given `combinable` are sent with the version they were made
 * from. The server then takes only an edit of its current version, so nothing
 * is replaced unseen: whoever comes second gets the other version, combines
 * the two (`merge` of `applyResponse`) and sends the result. As the server
 * puts all edits in one order, that ends with the same value everywhere.
 */

import type { RoomVersion } from "./types";

/** App data by room key (`area`, `q:<question key>`); JSON values only. */
export type RoomRecords = Record<string, unknown>;

/** A `RoomEntry` before encryption; `value` null means deleted. */
export interface PlainEntry {
    key: string;
    updatedAt: number;
    clientId: string;
    value: unknown;
    /** See `RoomChange`; only in what is sent. */
    base?: RoomVersion | null;
}

export interface PlainResponse {
    now: number;
    rev: number;
    changes: PlainEntry[];
}

export interface TrackedRecord {
    value: unknown;
    /** Version last received from the server; 0 and "" if never. */
    updatedAt: number;
    clientId: string;
    /** Present while a local edit has not been confirmed by the server. */
    pending?: {
        /** Local clock time of the edit. */
        localAt: number;
        /** Lowest `updatedAt` that still beats the version that was edited. */
        floor: number;
        /**
         * The value of the version above, which was edited; null if there was
         * none. Absent if the edit can't be combined with others.
         */
        base?: unknown;
        /** Values sent since then without an answer, which may have arrived. */
        sent?: unknown[];
    };
}

export interface RoomState {
    clientId: string;
    rev: number;
    /** Server time minus local time; null before the first response. */
    clockOffset: number | null;
    records: Record<string, TrackedRecord>;
}

export const createRoomState = (clientId: string): RoomState => ({
    clientId,
    rev: 0,
    clockOffset: null,
    records: {},
});

const canonical = (value: unknown): string =>
    JSON.stringify(value ?? null, (_, v) =>
        v && typeof v === "object" && !Array.isArray(v)
            ? Object.fromEntries(
                  Object.keys(v)
                      .sort()
                      .map((k) => [k, v[k]]),
              )
            : v,
    );

export const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** Whether an edit of `base` (null: a new record) may be combined. */
export type Combinable = (
    key: string,
    base: unknown,
    value: unknown,
) => boolean;

/**
 * Combines two edits of `base`; undefined lets the later one win as a whole.
 * Called at most once per record and response.
 */
export type Merge = (
    key: string,
    base: unknown,
    mine: unknown,
    theirs: unknown,
    options: { mineIsLater: boolean; sent: unknown[] },
) => unknown | undefined;

/** Records local additions, edits and deletions as pending changes. */
export function trackLocal(
    state: RoomState,
    local: RoomRecords,
    localNow: number,
    combinable?: Combinable,
): RoomState {
    const records = { ...state.records };
    for (const key of new Set([
        ...Object.keys(records),
        ...Object.keys(local),
    ])) {
        const known = records[key];
        const value = local[key] ?? null;
        if (same(value, known?.value)) continue;
        const pending = known?.pending;
        const base = known?.value ?? null;
        records[key] = {
            value,
            updatedAt: known?.updatedAt ?? 0,
            clientId: known?.clientId ?? "",
            pending: {
                ...(pending ??
                    (combinable?.(key, base, value) ? { base } : {})),
                localAt: Math.max(localNow, (pending?.localAt ?? -1) + 1),
                floor: pending?.floor ?? (known ? known.updatedAt + 1 : 0),
            },
        };
    }
    return { ...state, records };
}

const stamp = (record: TrackedRecord, offset: number) =>
    Math.max(
        Math.round(record.pending!.localAt + offset),
        record.pending!.floor,
    );

/** The changes to send; at most 500, and none before the first response. */
export function outgoingChanges(state: RoomState): PlainEntry[] {
    const offset = state.clockOffset;
    if (offset === null) return [];
    return Object.entries(state.records)
        .filter(([, record]) => record.pending)
        .slice(0, 500)
        .map(([key, record]) => ({
            key,
            updatedAt: stamp(record, offset),
            clientId: state.clientId,
            value: record.value,
            ...(record.pending!.base !== undefined && {
                base: record.clientId
                    ? { updatedAt: record.updatedAt, clientId: record.clientId }
                    : null,
            }),
        }));
}

/** Unanswered values worth remembering, the latest of them. */
const MAX_SENT = 5;

/**
 * Remembers what is about to be sent. If the answer gets lost, the edit may
 * have arrived all the same, and others may have built on it: then it must not
 * be taken for theirs. Keep the result before sending.
 */
export function markSent(state: RoomState, sent: PlainEntry[]): RoomState {
    const records = { ...state.records };
    for (const { key, value, base } of sent) {
        const record = records[key];
        if (base === undefined || !record?.pending) continue;
        const before = record.pending.sent ?? [];
        if (before.some((old) => same(old, value))) continue;
        records[key] = {
            ...record,
            pending: {
                ...record.pending,
                sent: [...before, value].slice(-MAX_SENT),
            },
        };
    }
    return { ...state, records };
}

const isNewer = (
    a: { updatedAt: number; clientId: string },
    b: { updatedAt: number; clientId: string },
) =>
    a.updatedAt !== b.updatedAt
        ? a.updatedAt > b.updatedAt
        : a.clientId > b.clientId;

/**
 * What becomes of a pending edit which knows its base, now that the server has
 * another version of the record.
 */
function rebase(
    key: string,
    known: TrackedRecord,
    incoming: TrackedRecord,
    ours: RoomVersion,
    merge?: Merge,
): TrackedRecord {
    const pending = known.pending!;
    // Late news of a version older than the one that was edited
    if (!isNewer(incoming, known)) return known;

    let value = known.value;
    if (incoming.clientId !== ours.clientId) {
        const mineIsLater = isNewer(ours, incoming);
        const merged = merge?.(key, pending.base, value, incoming.value, {
            mineIsLater,
            sent: pending.sent ?? [],
        });
        if (merged !== undefined) value = merged;
        else if (!mineIsLater) return incoming;
    }
    if (same(value, incoming.value)) return incoming;
    return {
        ...incoming,
        value,
        pending: {
            localAt: pending.localAt,
            floor: Math.max(pending.floor, incoming.updatedAt + 1),
            base: incoming.value,
        },
    };
}

/**
 * Merges a response into the state. `local` is the app data as it is now and
 * `sent` is what `outgoingChanges` returned for this request.
 */
export function applyResponse(
    state: RoomState,
    local: RoomRecords,
    sent: PlainEntry[],
    response: PlainResponse,
    localNow: number,
    { combinable, merge }: { combinable?: Combinable; merge?: Merge } = {},
): { state: RoomState; records: RoomRecords } {
    const tracked = trackLocal(state, local, localNow, combinable);
    const records = { ...tracked.records };
    const offset = response.now - localNow;
    const sentByKey = new Map(sent.map((entry) => [entry.key, entry]));

    for (const { key, value, updatedAt, clientId } of response.changes) {
        const known = records[key];
        const incoming = { value, updatedAt, clientId };
        const mine = sentByKey.get(key);
        if (!known) {
            records[key] = incoming;
        } else if (!known.pending) {
            if (isNewer(incoming, known)) records[key] = incoming;
        } else if (known.pending.base !== undefined) {
            const updatedAt = stamp(known, offset);
            const ours = { updatedAt, clientId: tracked.clientId };
            records[key] = rebase(key, known, incoming, ours, merge);
        } else if (mine && same(mine.value, known.value)) {
            // The server has judged this edit: its answer is final, whether it
            // is our edit (maybe with a clamped time) or a newer one.
            records[key] = incoming;
        } else {
            const ours = {
                updatedAt: stamp(known, offset),
                clientId: tracked.clientId,
            };
            if (clientId === tracked.clientId) {
                // An earlier edit of ours; the pending one must beat it.
                records[key] = {
                    ...known,
                    updatedAt,
                    clientId,
                    pending: {
                        ...known.pending,
                        floor: Math.max(known.pending.floor, updatedAt + 1),
                    },
                };
            } else if (isNewer(incoming, ours)) {
                records[key] = incoming;
            }
        }
    }

    const merged: RoomRecords = {};
    for (const [key, record] of Object.entries(records)) {
        if (record.value !== null) merged[key] = record.value;
    }

    return {
        state: {
            clientId: tracked.clientId,
            rev: Math.max(tracked.rev, response.rev),
            clockOffset: offset,
            records,
        },
        records: merged,
    };
}
