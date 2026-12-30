/**
 * Web Push without content: subscriptions, the VAPID signature, delayed
 * notices and what the single alarm of an object is for. Without Cloudflare
 * APIs, so that it can be tested.
 */
import type {
    NotifyRequest,
    PushSubscribeRequest,
} from "../../src/lib/share/types";

import { CLIENT_ID, EXPIRY_MS } from "./logic";

export const MAX_PUSH_BODY = 4096;
export const MAX_SUBSCRIPTIONS = 40;
export const MAX_DELAY_MS = 60 * 60_000;
/** Allowed wrongness of the clock of a phone. */
const DELAY_SLACK_MS = 60_000;
/** A question, a curse and an answer may well come within seconds. */
export const NOTIFY_BURST = 15;
export const NOTIFY_BURST_MS = 10_000;
/** Delayed notices of a room, both sides together. */
export const MAX_WAITING = 40;
export const NOTIFY_PER_HOUR = 500;
const HOUR_MS = 60 * 60_000;

/** Only these are ever called, so that nobody can make the server call others. */
const PUSH_HOSTS = ["fcm.googleapis.com", "android.googleapis.com"];
const PUSH_DOMAINS = [
    ".push.services.mozilla.com",
    ".push.apple.com",
    ".notify.windows.com",
];

export const isPushEndpoint = (endpoint: unknown): endpoint is string => {
    if (typeof endpoint !== "string" || endpoint.length > 1000) return false;
    let url: URL;
    try {
        url = new URL(endpoint);
    } catch {
        return false;
    }
    return (
        url.protocol === "https:" &&
        !url.port &&
        !url.username &&
        !url.password &&
        (PUSH_HOSTS.includes(url.hostname) ||
            PUSH_DOMAINS.some((d) => url.hostname.endsWith(d)))
    );
};

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);
const isClientId = (value: unknown): value is string =>
    typeof value === "string" && CLIENT_ID.test(value);
const NOTICE_ID = /^[A-Za-z0-9._:-]{1,64}$/;
const isRole = (value: unknown): value is "seeker" | "hider" =>
    value === "seeker" || value === "hider";

export function parseSubscribe(body: unknown): PushSubscribeRequest | null {
    if (!isObject(body) || !isObject(body.subscription)) return null;
    const { clientId, role } = body;
    const { endpoint } = body.subscription;
    if (!isClientId(clientId) || !isRole(role)) return null;
    if (!isPushEndpoint(endpoint)) return null;
    // Keys are only needed for content, which is never sent
    return { clientId, role, subscription: { endpoint } };
}

export const parseUnsubscribe = (body: unknown) =>
    isObject(body) && isClientId(body.clientId)
        ? { clientId: body.clientId }
        : null;

export function parseNotify(body: unknown, now: number): NotifyRequest | null {
    if (!isObject(body)) return null;
    const { to, from, at, cancel, id, only } = body;
    if (!isRole(to) || !isClientId(from)) return null;
    if (cancel !== undefined && typeof cancel !== "boolean") return null;
    if (id !== undefined && !(typeof id === "string" && NOTICE_ID.test(id)))
        return null;
    if (only !== undefined && !isClientId(only)) return null;
    if (at !== undefined) {
        if (!Number.isSafeInteger(at) || (at as number) < 0) return null;
        if ((at as number) > now + MAX_DELAY_MS + DELAY_SLACK_MS) return null;
    }
    return { to, from, at: at as number | undefined, cancel, id, only };
}

/* VAPID */

export interface Vapid {
    /** The 65 byte point, base64url. */
    publicKey: string;
    /** The 32 byte number, base64url. */
    privateKey: string;
    subject: string;
}

const toBase64Url = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=/g, "");

const fromBase64Url = (text: string) =>
    Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
        c.charCodeAt(0),
    );

const encodeJson = (value: unknown) =>
    toBase64Url(new TextEncoder().encode(JSON.stringify(value)));

export async function vapidHeader(
    vapid: Vapid,
    endpoint: string,
    now: number,
): Promise<string> {
    const point = fromBase64Url(vapid.publicKey);
    const key = await crypto.subtle.importKey(
        "jwk",
        {
            kty: "EC",
            crv: "P-256",
            x: toBase64Url(point.slice(1, 33)),
            y: toBase64Url(point.slice(33, 65)),
            d: vapid.privateKey,
        },
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["sign"],
    );
    const unsigned = `${encodeJson({ typ: "JWT", alg: "ES256" })}.${encodeJson({
        aud: new URL(endpoint).origin,
        exp: Math.floor(now / 1000) + 12 * 3600,
        sub: vapid.subject,
    })}`;
    const signature = await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        key,
        new TextEncoder().encode(unsigned),
    );
    const token = `${unsigned}.${toBase64Url(new Uint8Array(signature))}`;
    return `vapid t=${token}, k=${vapid.publicKey}`;
}

/* One room */

export interface PushStorage {
    get<T>(key: string): Promise<T | undefined>;
    put<T>(key: string, value: T): Promise<unknown>;
    getAlarm(): Promise<number | null>;
    setAlarm(at: number): Promise<unknown>;
    deleteAll(): Promise<unknown>;
}

type Role = NotifyRequest["to"];

type Waiting = Pick<NotifyRequest, "to" | "from" | "id" | "only"> & {
    at: number;
};

interface State {
    subs: { clientId: string; role: Role; endpoint: string }[];
    /** Per side at most one of each `id`, and one without. */
    pending: Waiting[];
    /** Asked for in the last hour; `later` if delayed. */
    sent: { to: Role; at: number; later?: boolean }[];
}

const EXPIRES = "expiresAt";
const PUSH = "push";

export class PushRoom {
    constructor(
        private storage: PushStorage,
        private vapid: Vapid | null,
        private send: typeof fetch = (input, init) => fetch(input, init),
        private now: () => number = Date.now,
    ) {}

    private async state(): Promise<State> {
        return (
            (await this.storage.get<State>(PUSH)) ?? {
                subs: [],
                pending: [],
                sent: [],
            }
        );
    }

    /** Rooms from before this have only the alarm to say when they expire. */
    private async expiresAt() {
        return (
            (await this.storage.get<number>(EXPIRES)) ??
            (await this.storage.getAlarm()) ??
            this.now() + EXPIRY_MS
        );
    }

    /** The one alarm serves both: the next notice or the expiry. */
    private async plan(expiresAt: number, state: State) {
        await this.storage.setAlarm(
            Math.min(expiresAt, ...state.pending.map((p) => p.at)),
        );
    }

    /** Puts the expiry off; called on every write. */
    async touch() {
        const expiresAt = this.now() + EXPIRY_MS;
        await this.storage.put(EXPIRES, expiresAt);
        await this.plan(expiresAt, await this.state());
    }

    async subscribe({ clientId, role, subscription }: PushSubscribeRequest) {
        const state = await this.state();
        const { endpoint } = subscription;
        const others = state.subs.filter(
            (s) => s.clientId !== clientId && s.endpoint !== endpoint,
        );
        if (others.length >= MAX_SUBSCRIPTIONS) return "full" as const;
        state.subs = [...others, { clientId, role, endpoint }];
        await this.storage.put(PUSH, state);
        return "ok" as const;
    }

    async unsubscribe(clientId: string) {
        const state = await this.state();
        state.subs = state.subs.filter((s) => s.clientId !== clientId);
        await this.storage.put(PUSH, state);
    }

    async notify({ to, from, at, cancel, id, only }: NotifyRequest) {
        const now = this.now();
        const state = await this.state();
        const expiresAt = await this.expiresAt();
        const later = !cancel && at !== undefined && at > now;
        // Every phone leaves the warnings of a planned rest here
        const same = (p: Waiting) =>
            p.to === to && p.id === id && p.at === at && p.only === only;
        if (later && id !== undefined && state.pending.some(same)) {
            return "ok" as const;
        }
        if (!cancel) {
            state.sent = state.sent.filter((s) => now - s.at < HOUR_MS);
            const recent = state.sent.filter(
                (s) => s.to === to && !s.later && now - s.at < NOTIFY_BURST_MS,
            );
            if (
                state.sent.length >= NOTIFY_PER_HOUR ||
                (!later && recent.length >= NOTIFY_BURST)
            ) {
                return "limit" as const;
            }
            state.sent.push({ to, at: now, ...(later && { later }) });
        }
        // One at once leaves those that wait alone
        if (cancel || later) {
            state.pending = state.pending.filter(
                (p) => p.to !== to || p.id !== id,
            );
        }
        if (later) {
            if (state.pending.length >= MAX_WAITING) return "limit" as const;
            state.pending.push({ to, from, at, id, only });
        }
        await this.storage.put(EXPIRES, expiresAt);
        await this.storage.put(PUSH, state);
        await this.plan(expiresAt, state);
        if (!cancel && !later) await this.deliver({ to, from, only });
        return "ok" as const;
    }

    private async deliver({
        to,
        from,
        only,
    }: Pick<Waiting, "to" | "from" | "only">) {
        const vapid = this.vapid;
        if (!vapid) return;
        const { subs } = await this.state();
        const gone = new Set<string>();
        await Promise.all(
            subs
                .filter((s) =>
                    only
                        ? s.clientId === only
                        : s.role === to && s.clientId !== from,
                )
                .map(async ({ endpoint }) => {
                    try {
                        const response = await this.send(endpoint, {
                            method: "POST",
                            redirect: "manual",
                            signal: AbortSignal.timeout(10_000),
                            headers: {
                                Authorization: await vapidHeader(
                                    vapid,
                                    endpoint,
                                    this.now(),
                                ),
                                TTL: "900",
                                Urgency: "high",
                                Topic: to,
                            },
                        });
                        if (
                            response.status === 404 ||
                            response.status === 410
                        ) {
                            gone.add(endpoint);
                        }
                    } catch (error) {
                        console.error(error);
                    }
                }),
        );
        if (gone.size === 0) return;
        // Read again: others may have subscribed meanwhile
        const state = await this.state();
        state.subs = state.subs.filter((s) => !gone.has(s.endpoint));
        await this.storage.put(PUSH, state);
    }

    async alarm() {
        const now = this.now();
        const state = await this.state();
        const expiresAt = await this.storage.get<number>(EXPIRES);
        // Without one, this is the expiry of an older room
        if (expiresAt === undefined || expiresAt <= now) {
            await this.storage.deleteAll();
            return;
        }
        const due = state.pending.filter((p) => p.at <= now);
        state.pending = state.pending.filter((p) => p.at > now);
        await this.storage.put(PUSH, state);
        await this.plan(expiresAt, state);
        for (const notice of due) await this.deliver(notice);
    }
}
