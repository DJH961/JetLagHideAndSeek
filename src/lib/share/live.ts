/**
 * The live connection of a room: tells at once that something changed, so that
 * the next sync need not wait for its turn, and carries touches. An extra on
 * top of polling: whenever it is missing, everything works as without it.
 */
import { liveUrl } from "./api";
import { decryptJson, encryptJson, importKey } from "./crypto";
import type { LiveMessage } from "./types";

/**
 * "Ben is moving the pin": what a seeker does with a DRAFT at this moment.
 * Every phone in the room can read it, those of the hiders as well, and it is
 * only for seekers to send. NOTHING OF A HIDER MAY EVER BE SENT: no station,
 * spot, distance or anything worked out from them. Hiders never call
 * `sendTouch`, and their app shows nothing of what `onTouch` brings.
 */
export interface Touch {
    clientId: string;
    name: string;
    /** Of the draft. */
    key: number;
    /** What is being changed, e.g. "pin" or "radius". */
    control: string;
    /** Server time in milliseconds. */
    at: number;
    lat?: number;
    lng?: number;
    /** They let go of it without changing it. */
    released?: boolean;
}

/**
 * "waiting": not connected, trying again soon. "off": closed, hidden, or the
 * server has no live connection; tried again after some minutes.
 */
export type LiveState = "connecting" | "open" | "waiting" | "off";

export interface LiveOptions {
    roomId: string;
    clientId: string;
    /** The room key as in the link. */
    key: string;
    /**
     * The room is at `rev`: after changes by others, and on each connecting.
     * Sync if that is above the `rev` of the room state.
     */
    onRev: (rev: number) => void;
    onTouch: (touch: Touch) => void;
    onState?: (state: LiveState) => void;
}

export interface Live {
    /** Passed on if connected, else dropped; may be called on every move. */
    sendTouch: (touch: Omit<Touch, "clientId">) => void;
    close: () => void;
}

type Socket = Pick<
    WebSocket,
    "send" | "close" | "onopen" | "onmessage" | "onclose" | "onerror"
>;

export interface LiveDeps {
    connect: (url: string) => Socket;
    url: typeof liveUrl;
    now: () => number;
    setTimeout: (run: () => void, ms: number) => unknown;
    clearTimeout: (timer: unknown) => void;
    random: () => number;
    isVisible: () => boolean;
    /** Each returns a function which removes the listener. */
    onVisibilityChange: (listener: () => void) => () => void;
    onOnline: (listener: () => void) => () => void;
}

const listen = (
    target: EventTarget | undefined,
    type: string,
    listener: () => void,
) => {
    target?.addEventListener(type, listener);
    return () => target?.removeEventListener(type, listener);
};

const defaultDeps: LiveDeps = {
    connect: (url) => new WebSocket(url),
    url: liveUrl,
    now: () => Date.now(),
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: (timer) => clearTimeout(timer as any),
    random: Math.random,
    isVisible: () =>
        typeof document === "undefined" ||
        document.visibilityState === "visible",
    onVisibilityChange: (listener) =>
        listen(
            typeof document === "undefined" ? undefined : document,
            "visibilitychange",
            listener,
        ),
    onOnline: (listener) =>
        listen(
            typeof window === "undefined" ? undefined : window,
            "online",
            listener,
        ),
};

export const PING_MS = 25_000;
/** How long an answer may take, also that to connecting. */
export const ANSWER_MS = 10_000;
export const FIRST_RETRY_MS = 1000;
export const MAX_RETRY_MS = 30_000;
/** After this many tries without ever connecting, the server is an old one. */
export const TRIES = 3;
export const QUIET_MS = 5 * 60_000;
/** At most this often, so that the server passes on every touch. */
export const TOUCH_MS = 120;
/** The server closed this socket because the phone has too many. */
const REPLACED = 4000;

const isTouch = (value: any): value is Touch =>
    !!value &&
    [value.clientId, value.name, value.control].every(
        (text) => typeof text === "string",
    ) &&
    [value.key, value.at].every(Number.isFinite) &&
    [value.lat, value.lng].every((x) => x === undefined || Number.isFinite(x));

export function openLive(
    { roomId, clientId, key, onRev, onTouch, onState }: LiveOptions,
    overrides: Partial<LiveDeps> = {},
): Live {
    const deps = { ...defaultDeps, ...overrides };
    const url = deps.url(roomId, clientId);
    const cryptoKey = importKey(key);
    // Reported when it is used
    cryptoKey.catch(() => {});

    let state: LiveState | null = null;
    let socket: Socket | null = null;
    let closed = false;
    let everOpen = false;
    let failures = 0;
    let quietUntil = 0;
    /** The next try, ping or time-out; there is only ever one of them. */
    let timer: unknown = null;

    const setState = (next: LiveState) => {
        if (state === next) return;
        state = next;
        onState?.(next);
    };
    const plan = (run: () => void, ms: number) => {
        deps.clearTimeout(timer);
        timer = deps.setTimeout(run, ms);
    };

    const drop = () => {
        const old = socket;
        socket = null;
        if (!old) return;
        old.onopen = old.onmessage = old.onclose = old.onerror = null;
        try {
            old.close();
        } catch {
            // Was not open yet
        }
    };

    const lost = (code?: number) => {
        drop();
        failures++;
        if (code === REPLACED || (!everOpen && failures >= TRIES)) {
            quietUntil = deps.now() + QUIET_MS;
            failures = 0;
            setState("off");
            plan(connect, QUIET_MS);
            return;
        }
        setState("waiting");
        const wait = Math.min(
            FIRST_RETRY_MS * 2 ** (failures - 1),
            MAX_RETRY_MS,
        );
        // Not all phones at once after the server was away
        plan(connect, wait * (0.75 + deps.random() / 2));
    };

    /** Asks for a sign of life after a silence. */
    const heard = () => {
        plan(() => {
            socket?.send("ping");
            plan(() => lost(), ANSWER_MS);
        }, PING_MS);
    };

    /** Decrypting takes varying time; touches stay in order. */
    let received: Promise<unknown> = Promise.resolve();
    const receive = (data: unknown) => {
        let message: LiveMessage;
        try {
            message = JSON.parse(String(data));
        } catch {
            return; // "pong"
        }
        if (message?.type === "rev" && Number.isFinite(message.rev)) {
            onRev(message.rev);
        } else if (message?.type === "touch") {
            const { blob } = message;
            received = received
                .then(async () => {
                    const touch = await decryptJson(await cryptoKey, blob);
                    if (closed || !isTouch(touch)) return;
                    if (touch.clientId !== clientId) onTouch(touch);
                })
                .catch(() => {});
        }
    };

    function connect() {
        if (closed || socket || !url || !deps.isVisible()) return;
        setState("connecting");
        let opened: Socket;
        try {
            opened = deps.connect(url);
        } catch {
            lost();
            return;
        }
        socket = opened;
        plan(() => lost(), ANSWER_MS);
        opened.onopen = () => {
            everOpen = true;
            setState("open");
            heard();
        };
        opened.onmessage = ({ data }) => {
            // Only now, so that a server which hangs up at once is not hurried
            failures = 0;
            heard();
            receive(data);
        };
        opened.onclose = ({ code }) => lost(code);
        opened.onerror = () => lost();
    }

    const pause = () => {
        deps.clearTimeout(timer);
        drop();
        setState("off");
    };
    const removeListeners = [
        deps.onVisibilityChange(() => {
            if (!deps.isVisible()) pause();
            else if (!socket) {
                const quiet = quietUntil - deps.now();
                if (quiet > 0) plan(connect, quiet);
                else connect();
            }
        }),
        deps.onOnline(() => {
            // The old one may be dead without knowing it
            drop();
            failures = 0;
            quietUntil = 0;
            connect();
        }),
    ];

    /** The latest of each control, so that a release is never skipped. */
    const waiting = new Map<string, Omit<Touch, "clientId">>();
    let touchTimer: unknown = null;
    let sending: Promise<unknown> = Promise.resolve();
    const flush = () => {
        touchTimer = null;
        const target = socket;
        if (!target || state !== "open") waiting.clear();
        const [next] = waiting;
        if (!next || !target) return;
        const [id, touch] = next;
        waiting.delete(id);
        touchTimer = deps.setTimeout(flush, TOUCH_MS);
        const { name, key, control, at, lat, lng, released } = touch;
        // Field by field: nothing else may get out by mistake
        const value: Touch = {
            clientId,
            name,
            key,
            control,
            at,
            lat,
            lng,
            released,
        };
        sending = sending
            .then(async () => {
                const blob = await encryptJson(await cryptoKey, value);
                if (socket !== target) return;
                target.send(
                    JSON.stringify({
                        type: "touch",
                        blob,
                    } satisfies LiveMessage),
                );
            })
            .catch(() => {});
    };

    if (url && deps.isVisible()) connect();
    else setState("off");

    return {
        sendTouch: (touch) => {
            waiting.set(`${touch.key}:${touch.control}`, touch);
            if (touchTimer === null) flush();
        },
        close: () => {
            if (closed) return;
            closed = true;
            removeListeners.forEach((remove) => remove());
            deps.clearTimeout(touchTimer);
            pause();
        },
    };
}
