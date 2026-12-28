/**
 * Contract between the app and the sharing service in `worker/`.
 *
 * Everything the service stores is encrypted on the phone. The key only ever
 * lives in the URL fragment (`#...`), which browsers never send to a server.
 *
 * Snapshots
 *   POST /s            body: encrypted bytes      -> 201 { id }
 *   GET  /s/:id                                   -> 200 encrypted bytes | 404
 * Rooms
 *   POST /r                                       -> 201 { id }
 *   POST /r/:id/sync   body: SyncRequest          -> 200 SyncResponse | 404
 * Live connection, for phones that are looking at the app
 *   GET  /r/:id/live?client=<clientId>  WebSocket of `LiveMessage`s
 *       -> 101 | 400 | 403 wrong origin | 404 | 426 no WebSocket
 *     The server sends `rev` on connecting and after changes by others, and
 *     passes on a `touch` to the others without storing it. A text "ping" is
 *     answered with "pong".
 * Push notifications without content; all answer 501 without the server keys
 *   GET  /push/key                                -> 200 { key }
 *   POST /r/:id/subscribe    body: PushSubscribeRequest -> 204 | 404
 *   POST /r/:id/unsubscribe  body: { clientId }         -> 204 | 404
 *   POST /r/:id/notify       body: NotifyRequest        -> 204 | 404 | 429
 *
 * Ids are 22 random base64url characters. Data is deleted 30 days after the
 * last write. Bodies over 1 MB are rejected with 413, malformed ones with 400.
 */

/** One synced record. `key` is `q:<question key>` or `area`. */
export interface RoomEntry {
    key: string;
    /** Edit time in server milliseconds (local clock + measured offset). */
    updatedAt: number;
    /** Who made the edit; breaks ties between equal `updatedAt` values. */
    clientId: string;
    /** Encrypted JSON as base64url, or null when the record was deleted. */
    blob: string | null;
}

/** Identifies one version of a record. */
export type RoomVersion = Pick<RoomEntry, "updatedAt" | "clientId">;

/** A record as it is sent. */
export interface RoomChange extends RoomEntry {
    /**
     * The version this edit was made from, null for none. If the server has
     * another one it keeps that and returns it, whichever is newer. Without
     * `base` the newer one wins. Servers from before this ignore the field.
     */
    base?: RoomVersion | null;
}

export interface SyncRequest {
    clientId: string;
    /** Encrypted `Presence` (older versions: the name), base64url. */
    name: string;
    /** Highest `rev` this phone has already received; 0 for everything. */
    since: number;
    changes: RoomChange[];
}

export interface SyncResponse {
    /** Server time in milliseconds, used to correct wrong phone clocks. */
    now: number;
    /** Current revision; send back as `since` next time. */
    rev: number;
    /** Records that changed after `since`, including rejected older edits. */
    changes: RoomEntry[];
    /** Phones seen in the last 60 minutes. */
    clients: { clientId: string; name: string; seenAt: number }[];
}

export interface PushSubscribeRequest {
    clientId: string;
    role: "seeker" | "hider";
    subscription: { endpoint: string };
}

export interface NotifyRequest {
    /** Everyone of this side is notified, except `from`. */
    to: "seeker" | "hider";
    from: string;
    /** Server milliseconds, at most an hour ahead; at once if absent. */
    at?: number;
    /**
     * Names a delayed notice, so that several can wait: up to 64 of
     * `A-Za-z0-9._:-`. One with the same `to` and `id`, or both without an
     * `id`, replaces the other. A notice sent at once leaves all of them alone.
     */
    id?: string;
    /** Drops the delayed notice of this `to` and `id` instead of sending. */
    cancel?: boolean;
    /** Only this phone is notified, on whichever side, even if it is `from`. */
    only?: string;
}

export type LiveMessage =
    /** The room is at this revision; sync if you are not. */
    | { type: "rev"; rev: number }
    /** An encrypted `Touch`, see `live.ts`. */
    | { type: "touch"; blob: string };
