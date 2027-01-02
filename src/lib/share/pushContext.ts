/**
 * What `public/push-sw.js` needs to say what happened while the app is closed:
 * the room and its key, and the words only the app knows. Kept in the same
 * origin storage as the room itself, and dropped on leaving.
 */
import { notifyRoom } from "./api";
import { encryptJson, importKey } from "./crypto";
import type { Presence } from "./gameRoom";

export const CACHE = "jetlag-push";

export interface PushContext {
    server: string;
    room: string;
    key: string;
    clientId: string;
    role: "seeker" | "hider";
    /** Sent as it is, so that the sync changes nothing about this player. */
    presence: Presence;
    name?: string;
    /** Server time minus this phone's. */
    offset: number;
    /** By question key. */
    titles: Record<string, string>;
    numbers: Record<string, number>;
    /** By "<type>:<category>", for questions not seen yet. */
    names: Record<string, string>;
    minutes: Record<string, number>;
    /** Played without a time limit: no warnings. */
    noTimer?: boolean;
    /** Answers last seen, by "<key>-<at>". */
    answers: Record<string, string>;
    /** Entered answers waiting for the hiders, by question key. */
    entered: Record<string, string>;
    /** What the app has said already. */
    told: string[];
    vibrate: boolean;
    /** Whether this hider has a station, never which. It stays on the phone. */
    station: boolean;
    /** The planned rests of the round, which are in no record. */
    rests: { from: number; to: number; id: number }[];
}

const at = async () => {
    if (typeof caches === "undefined") return null;
    const worker = await navigator.serviceWorker?.getRegistration();
    if (!worker) return null;
    return {
        cache: await caches.open(CACHE),
        url: new URL("push-room", worker.scope),
    };
};

/** Null forgets it. */
export async function savePushContext(context: PushContext | null) {
    const found = await at();
    if (!found) return;
    const { cache, url } = found;
    if (!context) {
        await cache.delete(url);
        return;
    }
    const old = (await (await cache.match(url))?.json()) as
        | (PushContext & { plain?: Presence })
        | undefined;
    let { presence } = context;
    // A paused watch has no fix: the last one is still where it was
    const last = old?.room === context.room ? old.plain?.location : undefined;
    if (presence.role === "seeker" && !presence.location && last) {
        presence = { ...presence, location: last };
    }
    await cache.put(
        url,
        new Response(
            JSON.stringify({
                ...context,
                plain: presence,
                presence: undefined,
                name: await encryptJson(await importKey(context.key), presence),
            }),
        ),
    );
}

const TEST_MS = 10_000;

/**
 * Has the server push to this phone in a while, so that it can be locked
 * first. A server from before `only` leaves out the sender and tells the whole
 * side, so it is sent under another name; it also keeps one waiting notice per
 * side, so none is asked for while a held back answer waits there.
 */
export async function testPush(
    session: {
        id: string;
        clientId: string;
        state: {
            clockOffset: number | null;
            records: Record<string, { value: unknown }>;
        };
    },
    role: PushContext["role"],
) {
    const found = await at();
    if (!found) return false;
    const now = Date.now();
    const server = now + (session.state.clockOffset ?? 0);
    const held = Object.entries(session.state.records).some(
        ([key, { value }]) =>
            key.startsWith("q:reply-") &&
            ((value as { revealAt?: number } | null)?.revealAt ?? 0) > server,
    );
    if (role === "seeker" && held) return false;
    await found.cache.put(
        new URL("push-test", found.url),
        new Response(String(now)),
    );
    await notifyRoom(session.id, {
        to: role,
        from: `test-${session.clientId}`.slice(0, 64),
        at: Math.round(server + TEST_MS),
        id: `test-${session.clientId}`.slice(0, 64),
        only: session.clientId,
    });
    return true;
}
