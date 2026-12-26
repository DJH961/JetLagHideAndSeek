/** Server rules without any Cloudflare APIs, so that they can be tested. */
import type {
    RoomEntry,
    SyncRequest,
    SyncResponse,
} from "../../src/lib/share/types";

export const MAX_BODY_BYTES = 1024 * 1024;
export const MAX_ROOM_ENTRIES = 500;
export const MAX_FUTURE_MS = 60_000;
export const PRESENCE_WRITE_MS = 30_000;
export const PRESENCE_VISIBLE_MS = 5 * 60_000;
export const EXPIRY_MS = 30 * 24 * 60 * 60_000;

export type StoredEntry = RoomEntry & { rev: number };
export type Client = SyncResponse["clients"][number];

const ID = /^[A-Za-z0-9_-]{22}$/;
const CLIENT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const BASE64URL = /^[A-Za-z0-9_-]*$/;
const ORIGIN =
    /^(https:\/\/djh961\.github\.io|http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?)$/;

export const isId = (id: string) => ID.test(id);

export const isAllowedOrigin = (origin: string) => ORIGIN.test(origin);

const isCount = (value: unknown): value is number =>
    Number.isSafeInteger(value) && (value as number) >= 0;

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const isEntry = (value: unknown): value is RoomEntry =>
    isObject(value) &&
    typeof value.key === "string" &&
    value.key.length <= 100 &&
    (value.key === "area" || /^q:.+$/.test(value.key)) &&
    isCount(value.updatedAt) &&
    typeof value.clientId === "string" &&
    CLIENT_ID.test(value.clientId) &&
    (value.blob === null ||
        (typeof value.blob === "string" && BASE64URL.test(value.blob)));

/** Returns the request reduced to known fields, or null if it is malformed. */
export function parseSyncRequest(body: unknown): SyncRequest | null {
    if (!isObject(body)) return null;
    const { clientId, name, since, changes } = body;
    if (typeof clientId !== "string" || !CLIENT_ID.test(clientId)) return null;
    if (typeof name !== "string" || name.length > 1000) return null;
    if (!BASE64URL.test(name) || !isCount(since)) return null;
    if (!Array.isArray(changes) || changes.length > MAX_ROOM_ENTRIES)
        return null;
    if (!changes.every(isEntry)) return null;
    return {
        clientId,
        name,
        since,
        changes: changes.map(({ key, updatedAt, clientId, blob }) => ({
            key,
            updatedAt,
            clientId,
            blob,
        })),
    };
}

/** True if (updatedAt, clientId) of `a` is lexicographically greater. */
export const isNewer = (a: RoomEntry, b: RoomEntry) =>
    a.updatedAt !== b.updatedAt
        ? a.updatedAt > b.updatedAt
        : a.clientId > b.clientId;

/**
 * Applies the changes of one sync to the stored records of a room.
 * `write` holds the records to persist. Returns null if the room would grow
 * beyond its limit, in which case nothing must be stored.
 */
export function applyChanges(
    stored: StoredEntry[],
    rev: number,
    request: Pick<SyncRequest, "since" | "changes">,
    now: number,
): { rev: number; write: StoredEntry[]; changes: RoomEntry[] } | null {
    const entries = new Map(stored.map((entry) => [entry.key, entry]));
    const write = new Map<string, StoredEntry>();
    const rejected = new Set<string>();

    for (const change of request.changes) {
        const updatedAt =
            change.updatedAt > now + MAX_FUTURE_MS ? now : change.updatedAt;
        const incoming = { ...change, updatedAt };
        const current = entries.get(change.key);
        if (current && !isNewer(incoming, current)) {
            rejected.add(change.key);
            continue;
        }
        const accepted = { ...incoming, rev: ++rev };
        entries.set(change.key, accepted);
        write.set(change.key, accepted);
    }

    if (entries.size > MAX_ROOM_ENTRIES) return null;

    const changes = [...entries.values()]
        .filter((e) => e.rev > request.since || rejected.has(e.key))
        .sort((a, b) => a.rev - b.rev)
        .map(({ key, updatedAt, clientId, blob }) => ({
            key,
            updatedAt,
            clientId,
            blob,
        }));

    return { rev, write: [...write.values()], changes };
}

export const shouldWritePresence = (seenAt: number | undefined, now: number) =>
    seenAt === undefined || now - seenAt >= PRESENCE_WRITE_MS;

export const visibleClients = (clients: Client[], now: number) =>
    clients.filter((c) => now - c.seenAt <= PRESENCE_VISIBLE_MS);
