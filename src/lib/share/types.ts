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
