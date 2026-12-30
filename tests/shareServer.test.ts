import { expect, test } from "vitest";

import {
    applyChanges,
    EXPIRY_MS,
    isAllowedOrigin,
    MAX_ROOM_ENTRIES,
    parseSyncRequest,
    shouldWritePresence,
    visibleClients,
} from "../worker/src/logic";
import {
    isPushEndpoint,
    MAX_DELAY_MS,
    MAX_SUBSCRIPTIONS,
    MAX_WAITING,
    NOTIFY_BURST,
    NOTIFY_BURST_MS,
    NOTIFY_PER_HOUR,
    parseNotify,
    parseSubscribe,
    PushRoom,
    vapidHeader,
} from "../worker/src/push";

const entry = (updatedAt: number, clientId = "a", key = "q:1") => ({
    key,
    updatedAt,
    clientId,
    blob: "x",
});

test("only a greater (updatedAt, clientId) replaces a record", () => {
    const stored = [{ ...entry(100, "b"), rev: 1 }];
    const apply = (change: ReturnType<typeof entry>) =>
        applyChanges(stored, 1, { since: 1, changes: [change] }, 1000)!;

    for (const older of [entry(99, "z"), entry(100, "a"), entry(100, "b")]) {
        const result = apply(older);
        expect(result.write).toEqual([]);
        expect(result.rev).toBe(1);
        // The winner is sent back although its rev is not above `since`.
        expect(result.changes).toEqual([entry(100, "b")]);
    }
    for (const newer of [entry(101, "a"), entry(100, "c")]) {
        const result = apply(newer);
        expect(result.rev).toBe(2);
        expect(result.write).toEqual([{ ...newer, rev: 2 }]);
        expect(result.changes).toEqual([newer]);
    }
});

test("times far in the future are clamped", () => {
    const apply = (at: number) =>
        applyChanges([], 0, { since: 0, changes: [entry(at)] }, 1000)!.write[0]
            .updatedAt;

    expect(apply(61_000)).toBe(61_000);
    expect(apply(61_001)).toBe(1000);
});

test("a room cannot exceed its entry limit", () => {
    const changes = Array.from({ length: MAX_ROOM_ENTRIES }, (_, i) =>
        entry(1, "a", `q:${i}`),
    );
    const full = applyChanges([], 0, { since: 0, changes }, 1000)!;
    const more = { since: 0, changes: [entry(1, "a", "area")] };

    expect(applyChanges(full.write, full.rev, more, 1000)).toBeNull();
});

test("request validation", () => {
    const valid = {
        clientId: "a",
        name: "",
        since: 0,
        changes: [entry(1), { ...entry(1, "a", "area"), blob: null }],
    };
    expect(parseSyncRequest(valid)).toEqual(valid);

    for (const bad of [
        null,
        { ...valid, clientId: "" },
        { ...valid, name: "not base64!" },
        { ...valid, since: -1 },
        { ...valid, changes: {} },
        { ...valid, changes: [{ ...entry(1), key: "other" }] },
        { ...valid, changes: [{ ...entry(1), updatedAt: 1.5 }] },
        { ...valid, changes: [{ ...entry(1), blob: 5 }] },
    ]) {
        expect(parseSyncRequest(bad)).toBeNull();
    }
});

test("allowed origins", () => {
    expect(isAllowedOrigin("https://djh961.github.io")).toBe(true);
    expect(isAllowedOrigin("http://localhost:4321")).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:8080")).toBe(true);
    expect(isAllowedOrigin("https://djh961.github.io.evil.com")).toBe(false);
    expect(isAllowedOrigin("http://localhost.evil.com")).toBe(false);
});

test("presence is throttled and expires", () => {
    expect(shouldWritePresence(undefined, 0)).toBe(true);
    expect(shouldWritePresence(0, 4999)).toBe(false);
    expect(shouldWritePresence(0, 5000)).toBe(true);
    const client = { clientId: "a", name: "", seenAt: 0 };
    expect(visibleClients([client], 3_600_000)).toHaveLength(1);
    expect(visibleClients([client], 3_600_001)).toHaveLength(0);
});

const PHONE = "https://fcm.googleapis.com/fcm/send/";

test("only known push services are called", () => {
    for (const good of [
        `${PHONE}abc`,
        "https://updates.push.services.mozilla.com/wpush/v2/x",
        "https://web.push.apple.com/x",
        "https://db5p.notify.windows.com/w/?token=x",
    ]) {
        expect(isPushEndpoint(good)).toBe(true);
    }
    for (const bad of [
        "http://fcm.googleapis.com/x",
        "https://fcm.googleapis.com.evil.com/x",
        "https://evilpush.apple.com/x",
        "https://user@fcm.googleapis.com/x",
        "https://fcm.googleapis.com:8443/x",
        "https://127.0.0.1/x",
        `${PHONE}${"a".repeat(1000)}`,
    ]) {
        expect(isPushEndpoint(bad)).toBe(false);
    }
});

test("push requests are validated", () => {
    const sub = {
        clientId: "a",
        role: "hider",
        subscription: { endpoint: PHONE, keys: { auth: "x" } },
    };
    // Nothing but the address is kept
    expect(parseSubscribe(sub)?.subscription).toEqual({ endpoint: PHONE });
    expect(parseSubscribe({ ...sub, role: "admin" })).toBeNull();
    expect(parseSubscribe({ ...sub, clientId: "" })).toBeNull();
    expect(parseSubscribe({ ...sub, subscription: PHONE })).toBeNull();
    const notify = { to: "seeker", from: "a" };
    expect(parseNotify(notify, 0)).toEqual(notify);
    expect(parseNotify({ ...notify, at: MAX_DELAY_MS }, 0)).not.toBeNull();
    expect(parseNotify({ ...notify, at: 2 * MAX_DELAY_MS }, 0)).toBeNull();
    expect(parseNotify({ ...notify, to: "all" }, 0)).toBeNull();
    const named = { ...notify, id: "minute-0.42", only: "a", cancel: true };
    expect(parseNotify(named, 0)).toEqual(named);
    for (const id of ["", "a b", "a".repeat(65), 5]) {
        expect(parseNotify({ ...notify, id }, 0)).toBeNull();
    }
    expect(parseNotify({ ...notify, only: "" }, 0)).toBeNull();
});

const b64 = (data: ArrayBuffer) => Buffer.from(data).toString("base64url");
const decode = (text: string) =>
    JSON.parse(Buffer.from(text, "base64url").toString());

async function vapidKeys() {
    const pair = await crypto.subtle.generateKey(
        { name: "ECDSA", namedCurve: "P-256" },
        true,
        ["sign", "verify"],
    );
    const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    return {
        pair,
        vapid: {
            publicKey: b64(
                await crypto.subtle.exportKey("raw", pair.publicKey),
            ),
            privateKey: jwk.d!,
            subject: "https://example.org/",
        },
    };
}

test("the VAPID token is signed for the push service", async () => {
    const { pair, vapid } = await vapidKeys();
    const header = await vapidHeader(vapid, `${PHONE}abc`, 1_000_000);
    const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(key).toBe(vapid.publicKey);
    const [head, claims, signature] = token.split(".");
    expect(decode(head)).toEqual({ typ: "JWT", alg: "ES256" });
    expect(decode(claims)).toEqual({
        aud: "https://fcm.googleapis.com",
        exp: 1000 + 12 * 3600,
        sub: "https://example.org/",
    });
    expect(
        await crypto.subtle.verify(
            { name: "ECDSA", hash: "SHA-256" },
            pair.publicKey,
            Buffer.from(signature, "base64url"),
            new TextEncoder().encode(`${head}.${claims}`),
        ),
    ).toBe(true);
});

async function pushRoom() {
    const { vapid } = await vapidKeys();
    const data = new Map<string, unknown>();
    const world = {
        now: 1_000_000,
        alarm: null as number | null,
        calls: [] as string[],
        deleted: false,
        status: 201,
    };
    const storage = {
        get: async <T>(k: string) => structuredClone(data.get(k)) as T,
        put: async (k: string, v: unknown) => data.set(k, structuredClone(v)),
        getAlarm: async () => world.alarm,
        setAlarm: async (at: number) => void (world.alarm = at),
        deleteAll: async () => void (world.deleted = true),
    };
    const send = async (url: unknown, init: RequestInit) => {
        expect(init.headers).toMatchObject({ Urgency: "high", TTL: "900" });
        world.calls.push(String(url).slice(PHONE.length));
        return new Response(null, { status: world.status });
    };
    const room = new PushRoom(storage, vapid, send as typeof fetch, () => {
        return world.now;
    });
    const join = (clientId: string, role: "seeker" | "hider") =>
        room.subscribe({
            clientId,
            role,
            subscription: { endpoint: PHONE + clientId },
        });
    return { room, world, join };
}

test("notifies the other side but not the sender", async () => {
    const { room, world, join } = await pushRoom();
    await join("h1", "hider");
    await join("h2", "hider");
    await join("s1", "seeker");
    await room.notify({ to: "hider", from: "h1" });
    expect(world.calls).toEqual(["h2"]);
    world.status = 410;
    await room.notify({ to: "hider", from: "s1" });
    world.calls = [];
    await room.notify({ to: "hider", from: "s1" });
    expect(world.calls).toEqual([]);
});

test("limits subscriptions and notices", async () => {
    const { room, world, join } = await pushRoom();
    for (let i = 0; i < MAX_SUBSCRIPTIONS; i++) await join(`c${i}`, "seeker");
    expect(await join("more", "seeker")).toBe("full");
    expect(await join("c0", "hider")).toBe("ok");

    const notify = (to: "seeker" | "hider") => room.notify({ to, from: "x" });
    // A question, a curse and answers within the same second
    for (let i = 0; i < NOTIFY_BURST; i++) {
        expect(await notify("seeker")).toBe("ok");
    }
    expect(await notify("seeker")).toBe("limit");
    expect(await notify("hider")).toBe("ok");
    world.now += NOTIFY_BURST_MS;
    for (let i = NOTIFY_BURST + 1; i < NOTIFY_PER_HOUR; i++) {
        world.now += Math.ceil(NOTIFY_BURST_MS / NOTIFY_BURST);
        expect(await notify("seeker")).toBe("ok");
    }
    world.now += NOTIFY_BURST_MS;
    expect(await notify("seeker")).toBe("limit");
    world.now += 3_600_000;
    expect(await notify("seeker")).toBe("ok");
});

test("the same warning from every phone of a large group counts once", async () => {
    const { room, world, join } = await pushRoom();
    await join("s1", "seeker");
    const at = world.now + 60_000;
    for (let i = 0; i < NOTIFY_PER_HOUR; i++) {
        const rest = { to: "seeker" as const, from: `p${i}`, at, id: "rest-1" };
        expect(await room.notify(rest)).toBe("ok");
    }
    expect(await room.notify({ to: "seeker", from: "x" })).toBe("ok");
    world.calls = [];
    world.now = at;
    await room.alarm();
    expect(world.calls).toEqual(["s1"]);
});

test("one alarm serves delayed notices and the expiry", async () => {
    const { room, world, join } = await pushRoom();
    await room.touch();
    const expiry = world.now + EXPIRY_MS;
    expect(world.alarm).toBe(expiry);
    await join("s1", "seeker");

    const at = world.now + 60_000;
    await room.notify({ to: "seeker", from: "h1", at });
    expect(world.alarm).toBe(at);
    expect(world.calls).toEqual([]);
    // A write in between must not lose the notice
    await room.touch();
    expect(world.alarm).toBe(at);

    world.now = at;
    await room.alarm();
    expect(world.calls).toEqual(["s1"]);
    expect(world.deleted).toBe(false);
    expect(world.alarm).toBeGreaterThan(at);

    world.now = world.alarm!;
    await room.alarm();
    expect(world.deleted).toBe(true);
});

test("several notices wait, each by its id", async () => {
    const { room, world, join } = await pushRoom();
    await join("h1", "hider");
    await join("s1", "seeker");
    const start = world.now;
    const later = (to: "seeker" | "hider", s: number, id?: string) =>
        room.notify({ to, from: "x", id, at: start + s * 1000 });
    const drop = (to: "seeker" | "hider", id?: string) =>
        room.notify({ to, from: "x", id, cancel: true });
    const until = async (s: number) => {
        world.calls = [];
        while (world.alarm! <= start + s * 1000) {
            world.now = world.alarm!;
            await room.alarm();
        }
        return world.calls;
    };

    await later("hider", 60, "minute-1");
    await later("hider", 90, "minute-2");
    await later("seeker", 70, "reply-1");
    await later("seeker", 80);
    expect(world.alarm).toBe(start + 60_000);
    // One at once, for either side, leaves them alone
    await room.notify({ to: "hider", from: "x" });
    await room.notify({ to: "seeker", from: "x" });
    expect(world.calls).toEqual(["h1", "s1"]);

    await drop("hider", "minute-1");
    expect(world.alarm).toBe(start + 70_000);
    await drop("hider"); // There is none without an id
    await later("seeker", 100, "reply-1"); // Put off
    expect(await until(95)).toEqual(["s1", "h1"]);
    expect(await until(105)).toEqual(["s1"]);

    // Waiting ones don't use up the burst, but there is a limit to them
    for (let i = 0; i < MAX_WAITING; i++) {
        expect(await later("hider", 200, `n${i}`)).toBe("ok");
    }
    expect(await later("seeker", 200, "more")).toBe("limit");
    expect(await later("hider", 300, "n0")).toBe("ok");
    expect(await room.notify({ to: "seeker", from: "x" })).toBe("ok");
});

test("a test notice reaches the phone that asked, and only that", async () => {
    const { room, world, join } = await pushRoom();
    for (const id of ["h1", "h2"]) await join(id, "hider");
    await join("s1", "seeker");
    await room.notify({ to: "hider", from: "h1", only: "h1" });
    expect(world.calls).toEqual(["h1"]);
    world.calls = [];
    const at = world.now + 5000;
    await room.notify({ to: "hider", from: "s1", only: "h2", at });
    world.now = at;
    await room.alarm();
    expect(world.calls).toEqual(["h2"]);
});

test("an older room keeps its expiry, and a cancel drops a notice", async () => {
    const { room, world } = await pushRoom();
    world.alarm = world.now + 1000 * 60_000;
    const expiry = world.alarm;
    await room.notify({ to: "seeker", from: "h", at: world.now + 5000 });
    await room.notify({ to: "seeker", from: "h", cancel: true });
    expect(world.alarm).toBe(expiry);

    const old = await pushRoom();
    await old.room.alarm();
    expect(old.world.deleted).toBe(true);
});
