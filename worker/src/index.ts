import { DurableObject } from "cloudflare:workers";

import type {
    NotifyRequest,
    PushSubscribeRequest,
    SyncRequest,
    SyncResponse,
} from "../../src/lib/share/types";

import {
    applyChanges,
    type Client,
    isAllowedOrigin,
    isId,
    MAX_BODY_BYTES,
    parseSyncRequest,
    PRESENCE_VISIBLE_MS,
    shouldWritePresence,
    type StoredEntry,
    visibleClients,
} from "./logic";
import {
    MAX_PUSH_BODY,
    parseNotify,
    parseSubscribe,
    parseUnsubscribe,
    PushRoom,
    type Vapid,
} from "./push";

interface Env {
    SHARE: DurableObjectNamespace<ShareObject>;
    /** Without these there is no push; everything else works. */
    VAPID_PUBLIC_KEY?: string;
    VAPID_PRIVATE_KEY?: string;
    VAPID_SUBJECT?: string;
}

const vapidOf = (env: Env): Vapid | null =>
    env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT
        ? {
              publicKey: env.VAPID_PUBLIC_KEY,
              privateKey: env.VAPID_PRIVATE_KEY,
              subject: env.VAPID_SUBJECT,
          }
        : null;

/**
 * One snapshot (`s:<id>`) or one room (`r:<id>`). Tables are only created by
 * `create*`, so looking up an unknown id leaves nothing behind.
 */
export class ShareObject extends DurableObject<Env> {
    private get sql() {
        return this.ctx.storage.sql;
    }

    private hasTable(name: string) {
        return (
            this.sql
                .exec(
                    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
                    name,
                )
                .toArray().length > 0
        );
    }

    private get push() {
        return new PushRoom(this.ctx.storage, vapidOf(this.env));
    }

    private touch() {
        return this.push.touch();
    }

    /** Null for an unknown room. */
    async subscribe(request: PushSubscribeRequest) {
        return this.hasTable("room") ? this.push.subscribe(request) : null;
    }

    async unsubscribe(clientId: string) {
        if (!this.hasTable("room")) return null;
        await this.push.unsubscribe(clientId);
        return "ok" as const;
    }

    async notify(request: NotifyRequest) {
        return this.hasTable("room") ? this.push.notify(request) : null;
    }

    async createSnapshot(data: ArrayBuffer): Promise<void> {
        this.sql.exec("CREATE TABLE snapshot (data BLOB NOT NULL)");
        this.sql.exec("INSERT INTO snapshot (data) VALUES (?)", data);
        await this.touch();
    }

    async readSnapshot(): Promise<ArrayBuffer | null> {
        if (!this.hasTable("snapshot")) return null;
        return this.sql
            .exec<{ data: ArrayBuffer }>("SELECT data FROM snapshot")
            .one().data;
    }

    async createRoom(): Promise<void> {
        this.sql.exec("CREATE TABLE room (rev INTEGER NOT NULL)");
        this.sql.exec("INSERT INTO room (rev) VALUES (0)");
        this.sql.exec(
            "CREATE TABLE entries (key TEXT PRIMARY KEY, updatedAt INTEGER NOT NULL, clientId TEXT NOT NULL, blob TEXT, rev INTEGER NOT NULL)",
        );
        this.sql.exec(
            "CREATE TABLE clients (clientId TEXT PRIMARY KEY, name TEXT NOT NULL, seenAt INTEGER NOT NULL)",
        );
        await this.touch();
    }

    /** Returns null for an unknown room and "full" if it has no space left. */
    async sync(request: SyncRequest): Promise<SyncResponse | "full" | null> {
        if (!this.hasTable("room")) return null;
        const now = Date.now();
        const stored = this.sql
            .exec("SELECT * FROM entries")
            .toArray() as unknown as StoredEntry[];
        const { rev } = this.sql
            .exec<{ rev: number }>("SELECT rev FROM room")
            .one();
        const result = applyChanges(stored, rev, request, now);
        if (!result) return "full";

        for (const e of result.write) {
            this.sql.exec(
                "INSERT OR REPLACE INTO entries (key, updatedAt, clientId, blob, rev) VALUES (?, ?, ?, ?, ?)",
                e.key,
                e.updatedAt,
                e.clientId,
                e.blob,
                e.rev,
            );
        }

        const seen = this.sql
            .exec<{
                seenAt: number;
            }>(
                "SELECT seenAt FROM clients WHERE clientId = ?",
                request.clientId,
            )
            .toArray()[0];
        if (shouldWritePresence(seen?.seenAt, now)) {
            this.sql.exec(
                "DELETE FROM clients WHERE seenAt < ?",
                now - PRESENCE_VISIBLE_MS,
            );
            this.sql.exec(
                "INSERT OR REPLACE INTO clients (clientId, name, seenAt) VALUES (?, ?, ?)",
                request.clientId,
                request.name,
                now,
            );
        }
        const clients = this.sql
            .exec("SELECT * FROM clients")
            .toArray() as unknown as Client[];

        if (result.write.length > 0) {
            this.sql.exec("UPDATE room SET rev = ?", result.rev);
            await this.touch();
        }

        return {
            now,
            rev: result.rev,
            changes: result.changes,
            clients: visibleClients(clients, now),
        };
    }

    async alarm(): Promise<void> {
        await this.push.alarm();
    }
}

const newId = () =>
    btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=/g, "");

/** Reads at most `MAX_BODY_BYTES`; null if the body is larger. */
async function readBody(request: Request): Promise<Uint8Array | null> {
    if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES)
        return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (request.body) {
        for await (const chunk of request.body as ReadableStream<Uint8Array>) {
            size += chunk.byteLength;
            if (size > MAX_BODY_BYTES) return null;
            chunks.push(chunk);
        }
    }
    const body = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return body;
}

const fail = (status: number) => new Response(null, { status });

const PUSH_ACTIONS = ["subscribe", "unsubscribe", "notify"];

async function pushRoute(
    request: Request,
    room: DurableObjectStub<ShareObject>,
    action: string,
): Promise<Response> {
    const bytes = await readBody(request);
    if (!bytes || bytes.byteLength > MAX_PUSH_BODY) return fail(413);
    let body: unknown;
    try {
        body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        return fail(400);
    }
    let result: "ok" | "full" | "limit" | null;
    if (action === "subscribe") {
        const parsed = parseSubscribe(body);
        if (!parsed) return fail(400);
        result = await room.subscribe(parsed);
    } else if (action === "unsubscribe") {
        const parsed = parseUnsubscribe(body);
        if (!parsed) return fail(400);
        result = await room.unsubscribe(parsed.clientId);
    } else {
        const parsed = parseNotify(body, Date.now());
        if (!parsed) return fail(400);
        result = await room.notify(parsed);
    }
    if (result === null) return fail(404);
    if (result === "full") return fail(400);
    if (result === "limit") return fail(429);
    return fail(204);
}

async function route(request: Request, env: Env): Promise<Response> {
    const [kind, id, action, extra] = new URL(request.url).pathname
        .slice(1)
        .split("/");
    const object = (name: string) => env.SHARE.get(env.SHARE.idFromName(name));
    const { method } = request;
    if (kind === "push" && id === "key" && action === undefined) {
        if (method !== "GET") return fail(404);
        const vapid = vapidOf(env);
        return vapid ? Response.json({ key: vapid.publicKey }) : fail(501);
    }
    if ((kind !== "s" && kind !== "r") || extra !== undefined) return fail(404);

    if (id === undefined) {
        if (method !== "POST") return fail(404);
        const body = await readBody(request);
        if (!body) return fail(413);
        const created = newId();
        if (kind === "s") {
            if (body.byteLength === 0) return fail(400);
            await object(`s:${created}`).createSnapshot(
                body.buffer as ArrayBuffer,
            );
        } else {
            await object(`r:${created}`).createRoom();
        }
        return Response.json({ id: created }, { status: 201 });
    }

    if (!isId(id)) return fail(404);

    if (kind === "s" && action === undefined && method === "GET") {
        const data = await object(`s:${id}`).readSnapshot();
        if (!data) return fail(404);
        return new Response(data, {
            headers: { "Content-Type": "application/octet-stream" },
        });
    }

    if (kind === "r" && PUSH_ACTIONS.includes(action) && method === "POST") {
        if (!vapidOf(env)) return fail(501);
        return pushRoute(request, object(`r:${id}`), action);
    }

    if (kind === "r" && action === "sync" && method === "POST") {
        const body = await readBody(request);
        if (!body) return fail(413);
        let parsed: SyncRequest | null;
        try {
            parsed = parseSyncRequest(
                JSON.parse(new TextDecoder().decode(body)),
            );
        } catch {
            parsed = null;
        }
        if (!parsed) return fail(400);
        const result = await object(`r:${id}`).sync(parsed);
        if (result === null) return fail(404);
        if (result === "full") return fail(400);
        return Response.json(result);
    }

    return fail(404);
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const origin = request.headers.get("Origin") ?? "";
        const cors: Record<string, string> = { Vary: "Origin" };
        if (isAllowedOrigin(origin))
            cors["Access-Control-Allow-Origin"] = origin;

        if (request.method === "OPTIONS") {
            return new Response(null, {
                status: 204,
                headers: {
                    ...cors,
                    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
                    "Access-Control-Allow-Headers": "Content-Type",
                    "Access-Control-Max-Age": "86400",
                },
            });
        }

        let response: Response;
        try {
            response = await route(request, env);
        } catch (error) {
            console.error(error);
            response = fail(500);
        }
        const headers = new Headers(response.headers);
        for (const [name, value] of Object.entries(cors))
            headers.set(name, value);
        headers.set("Cache-Control", "no-store");
        return new Response(response.body, {
            status: response.status,
            headers,
        });
    },
};
