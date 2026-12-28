import { SHARE_API_URL } from "./config";
import {
    decryptJson,
    encryptJson,
    exportKey,
    fromBase64Url,
    generateKey,
    importKey,
    toBase64Url,
} from "./crypto";
import type {
    NotifyRequest,
    PushSubscribeRequest,
    SyncRequest,
    SyncResponse,
} from "./types";

const TIMEOUT_MS = 10_000;
/** Maps and photos are large, and the mobile network may be slow. */
const LARGE_TIMEOUT_MS = 60_000;

/** Any failure to talk to the sharing service. */
export class ShareError extends Error {
    constructor(
        message: string,
        readonly status?: number,
    ) {
        super(message);
        this.name = "ShareError";
    }
}

export class ShareUnavailableError extends ShareError {
    constructor() {
        super("Sharing is not configured");
        this.name = "ShareUnavailableError";
    }
}

export class ShareNotFoundError extends ShareError {
    constructor() {
        super("This share does not exist or has expired", 404);
        this.name = "ShareNotFoundError";
    }
}

async function request<T>(
    path: string,
    init: RequestInit,
    read: (response: Response) => Promise<T>,
    timeout = TIMEOUT_MS,
): Promise<T> {
    if (!SHARE_API_URL) throw new ShareUnavailableError();
    try {
        // The signal also covers reading the body.
        const response = await fetch(SHARE_API_URL.replace(/\/+$/, "") + path, {
            ...init,
            signal: AbortSignal.timeout(timeout),
        });
        if (response.status === 404) throw new ShareNotFoundError();
        if (!response.ok) {
            throw new ShareError(
                `Sharing service error ${response.status}`,
                response.status,
            );
        }
        return await read(response);
    } catch (error) {
        if (error instanceof ShareError) throw error;
        throw new ShareError(`Could not reach the sharing service: ${error}`);
    }
}

export async function createSnapshot(
    data: unknown,
): Promise<{ id: string; key: string }> {
    const key = await generateKey();
    const body = fromBase64Url(await encryptJson(key, data));
    const { id } = await request<{ id: string }>(
        "/s",
        { method: "POST", body },
        (r) => r.json(),
        LARGE_TIMEOUT_MS,
    );
    return { id, key: await exportKey(key) };
}

export async function loadSnapshot<T = unknown>(
    id: string,
    key: string,
): Promise<T> {
    const bytes = await request(
        `/s/${encodeURIComponent(id)}`,
        { method: "GET" },
        async (r) => new Uint8Array(await r.arrayBuffer()),
        LARGE_TIMEOUT_MS,
    );
    return decryptJson<T>(await importKey(key), toBase64Url(bytes));
}

/** Creates an empty room together with the key for its contents. */
export async function createRoom(): Promise<{ id: string; key: string }> {
    const key = await exportKey(await generateKey());
    const { id } = await request<{ id: string }>(
        "/r",
        { method: "POST" },
        (r) => r.json(),
    );
    return { id, key };
}

export const syncRoom = (id: string, req: SyncRequest): Promise<SyncResponse> =>
    request(
        `/r/${encodeURIComponent(id)}/sync`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(req),
        },
        (r) => r.json(),
    );

/** Address of the live connection; null if sharing is not configured. */
export const liveUrl = (id: string, clientId: string): string | null =>
    SHARE_API_URL
        ? `${SHARE_API_URL.replace(/\/+$/, "").replace(/^http/, "ws")}/r/${encodeURIComponent(id)}/live?client=${encodeURIComponent(clientId)}`
        : null;

/** The public key for push; fails with 404 or 501 where there is none. */
export const getPushKey = (): Promise<string> =>
    request("/push/key", { method: "GET" }, async (r) => (await r.json()).key);

const post = (path: string, body: unknown) =>
    request(
        path,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            // Also sent when the app is closed right afterwards
            keepalive: true,
        },
        async () => {},
    );

export const subscribePush = (id: string, body: PushSubscribeRequest) =>
    post(`/r/${encodeURIComponent(id)}/subscribe`, body);

export const unsubscribePush = (id: string, clientId: string) =>
    post(`/r/${encodeURIComponent(id)}/unsubscribe`, { clientId });

export const notifyRoom = (id: string, body: NotifyRequest) =>
    post(`/r/${encodeURIComponent(id)}/notify`, body);
