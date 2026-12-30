import { DurableObject } from "cloudflare:workers";

import type {
    LiveMessage,
    NotifyRequest,
    PushSubscribeRequest,
    SyncRequest,
    SyncResponse,
} from "../../src/lib/share/types";

import {
    type Allowance,
    applyChanges,
    type Client,
    CLIENT_ID,
    isAllowedOrigin,
    isId,
    MAX_BODY_BYTES,
    MAX_CLIENT_SOCKETS,
    MAX_SOCKETS,
    parseSyncRequest,
    parseTouch,
    PRESENCE_WRITE_MS,
    spend,
    type StoredEntry,
    TOUCH_BURST,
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

/** Where the storage keeps who is here. */
const PRESENT = "present";

/** What is known about an open live connection. */
interface Socket {
    clientId: string;
    since: number;
    touches: Allowance;
}

/** Close code for the oldest socket of a phone with too many. */
const LIVE_REPLACED = 4000;

/**
 * One snapshot (`s:<id>`) or one room (`r:<id>`). Tables are only created by
 * `create*`, so looking up an unknown id leaves nothing behind.
 */
export class ShareObject extends DurableObject<Env> {
    /**
     * The room as stored, so that phones which only look cost no reads: with
     * 15 of them, reading it each time uses up the free plan within hours.
     * Only this object ever writes it. Null until needed, and after a write
     * which failed.
     */
    private entries: StoredEntry[] | null = null;
    /** Who was here, stored together in one row, see `savePresence`. */
    private present: Map<string, Client> | null = null;
    private presenceAt = -Infinity;
    private presenceTimer: ReturnType<typeof setTimeout> | null = null;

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
        const stored = (this.entries ??= this.sql
            .exec("SELECT * FROM entries")
            .toArray() as unknown as StoredEntry[]);
        const { rev } = this.sql
            .exec<{ rev: number }>("SELECT rev FROM room")
            .one();
        const result = applyChanges(stored, rev, request, now);
        if (!result) return "full";

        if (result.write.length) this.entries = null;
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

        const present = await this.loadPresence();
        const { clientId, name } = request;
        present.set(clientId, { clientId, name, seenAt: now });
        this.savePresence(now);

        if (result.write.length > 0) {
            this.sql.exec("UPDATE room SET rev = ?", result.rev);
            const written = new Map(result.write.map((e) => [e.key, e]));
            this.entries = [
                ...stored.filter((e) => !written.has(e.key)),
                ...result.write,
            ];
            await this.touch();
            this.broadcast({ type: "rev", rev: result.rev }, (socket) => {
                return socket.clientId !== request.clientId;
            });
        }

        return {
            now,
            rev: result.rev,
            changes: result.changes,
            clients: visibleClients([...present.values()], now),
        };
    }

    private async loadPresence() {
        if (this.present) return this.present;
        // Rooms from before this have a row for each phone
        const old = this.sql
            .exec("SELECT * FROM clients")
            .toArray() as unknown as Client[];
        const now = await this.ctx.storage.get<Client[]>(PRESENT);
        // Another request may have been faster
        this.present ??= new Map(
            [...old, ...(now ?? [])].map((c) => [c.clientId, c]),
        );
        return this.present;
    }

    /**
     * Stores who is here, for all phones at once and not more often than every
     * few seconds. What waits is stored by a timer: a phone which stops showing
     * its location may be the last one to write.
     */
    private savePresence(now: number) {
        if (this.presenceTimer !== null) return;
        const store = () => {
            this.presenceTimer = null;
            if (!this.present || !this.hasTable("room")) return;
            this.presenceAt = Date.now();
            const list = visibleClients(
                [...this.present.values()],
                this.presenceAt,
            );
            this.present = new Map(list.map((c) => [c.clientId, c]));
            void this.ctx.storage.put(PRESENT, list);
        };
        const wait = this.presenceAt + PRESENCE_WRITE_MS - now;
        if (wait <= 0) store();
        else this.presenceTimer = setTimeout(store, wait);
    }

    async alarm(): Promise<void> {
        await this.push.alarm();
        if (this.hasTable("room")) return;
        this.entries = null;
        this.present = null;
    }

    private sockets() {
        return this.ctx.getWebSockets().map((ws) => ({
            ws,
            ...(ws.deserializeAttachment() as Socket),
        }));
    }

    private broadcast(
        message: LiveMessage,
        wanted: (socket: Socket & { ws: WebSocket }) => boolean,
    ) {
        const text = JSON.stringify(message);
        for (const socket of this.sockets()) {
            if (!wanted(socket)) continue;
            try {
                socket.ws.send(text);
            } catch {
                // Closing; the phone connects again by itself
            }
        }
    }

    /**
     * The live connection. The object may sleep while sockets are open
     * (hibernation), so what it knows about them is attached to them.
     */
    async fetch(request: Request): Promise<Response> {
        if (!this.hasTable("room")) return fail(404);
        const clientId = new URL(request.url).searchParams.get("client")!;
        const sockets = this.sockets().sort((a, b) => a.since - b.since);
        // The oldest of the same phone is most likely a dead one
        const own = sockets.filter((s) => s.clientId === clientId);
        const old = own.slice(
            0,
            Math.max(0, own.length + 1 - MAX_CLIENT_SOCKETS),
        );
        if (sockets.length - old.length >= MAX_SOCKETS) return fail(429);
        for (const { ws } of old) ws.close(LIVE_REPLACED, "replaced");

        const { 0: client, 1: server } = new WebSocketPair();
        const now = Date.now();
        this.ctx.acceptWebSocket(server);
        server.serializeAttachment({
            clientId,
            since: now,
            touches: { left: TOUCH_BURST, at: now },
        } satisfies Socket);
        this.ctx.setWebSocketAutoResponse(
            new WebSocketRequestResponsePair("ping", "pong"),
        );
        // So that nothing is missed between the last sync and this
        const { rev } = this.sql
            .exec<{ rev: number }>("SELECT rev FROM room")
            .one();
        server.send(JSON.stringify({ type: "rev", rev } satisfies LiveMessage));
        return new Response(null, { status: 101, webSocket: client });
    }

    async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
        const { clientId, since, touches } =
            ws.deserializeAttachment() as Socket;
        const left = spend(touches, Date.now());
        if (!left) return;
        ws.serializeAttachment({
            clientId,
            since,
            touches: left,
        } satisfies Socket);
        const blob = parseTouch(message);
        if (blob) this.broadcast({ type: "touch", blob }, (s) => s.ws !== ws);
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

    if (kind === "r" && action === "live" && method === "GET") {
        // Browsers let any page open a WebSocket, so CORS is no help here
        if (!isAllowedOrigin(request.headers.get("Origin") ?? ""))
            return fail(403);
        const client = new URL(request.url).searchParams.get("client") ?? "";
        if (!CLIENT_ID.test(client)) return fail(400);
        if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
            return fail(426);
        return object(`r:${id}`).fetch(request);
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
        if (response.webSocket) return response;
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
