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

export interface SyncRequest {
    clientId: string;
    /** Encrypted `Presence` (older versions: the name), base64url. */
    name: string;
    /** Highest `rev` this phone has already received; 0 for everything. */
    since: number;
    changes: RoomEntry[];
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
    /** Drops the delayed notice for `to` instead of sending one. */
    cancel?: boolean;
}
