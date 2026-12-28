import { expect, test, vi } from "vitest";

import { decryptJson, encryptJson, importKey } from "@/lib/share/crypto";
import {
    ANSWER_MS,
    type LiveDeps,
    type LiveState,
    openLive,
    PING_MS,
    QUIET_MS,
    type Touch,
    TOUCH_MS,
    TRIES,
} from "@/lib/share/live";

import {
    MAX_TOUCH_BYTES,
    parseTouch,
    spend,
    TOUCH_BURST,
    TOUCH_PER_SECOND,
} from "../worker/src/logic";

const KEY = "AAAAAAAAAAAAAAAAAAAAAA";
const TOUCH = {
    name: "Ben",
    key: 1,
    control: "pin",
    at: 5,
    lat: 1,
    lng: 2,
};

class FakeSocket {
    onopen: any = null;
    onmessage: any = null;
    onclose: any = null;
    onerror: any = null;
    sent: string[] = [];
    closed = false;
    send(text: string) {
        this.sent.push(text);
    }
    close() {
        this.closed = true;
    }
    open() {
        this.onopen({});
        this.push({ type: "rev", rev: 1 });
    }
    push(message: unknown) {
        this.onmessage({ data: JSON.stringify(message) });
    }
}

function setup() {
    const world = {
        now: 0,
        visible: true,
        sockets: [] as FakeSocket[],
        timers: [] as { at: number; run: () => void }[],
        show: () => {},
        online: () => {},
        states: [] as LiveState[],
        revs: [] as number[],
        touches: [] as Touch[],
        advance(ms: number) {
            const end = world.now + ms;
            for (;;) {
                const next = world.timers
                    .filter((t) => t.at <= end)
                    .sort((a, b) => a.at - b.at)[0];
                if (!next) break;
                world.timers = world.timers.filter((t) => t !== next);
                world.now = next.at;
                next.run();
            }
            world.now = end;
        },
    };
    const deps: LiveDeps = {
        url: (id, client) => `ws://x/r/${id}/live?client=${client}`,
        connect: () => {
            const socket = new FakeSocket();
            world.sockets.push(socket);
            return socket as any;
        },
        now: () => world.now,
        setTimeout: (run, ms) => {
            const timer = { at: world.now + ms, run };
            world.timers.push(timer);
            return timer;
        },
        clearTimeout: (timer) => {
            world.timers = world.timers.filter((t) => t !== timer);
        },
        random: () => 0.5,
        isVisible: () => world.visible,
        onVisibilityChange: (run) => {
            world.show = run;
            return () => (world.show = () => {});
        },
        onOnline: (run) => {
            world.online = run;
            return () => (world.online = () => {});
        },
    };
    const live = openLive(
        {
            roomId: "room",
            clientId: "me",
            key: KEY,
            onRev: (rev) => world.revs.push(rev),
            onTouch: (touch) => world.touches.push(touch),
            onState: (state) => world.states.push(state),
        },
        deps,
    );
    const last = () => world.sockets[world.sockets.length - 1];
    return { world, live, last };
}

test("tells about changes, and connects again after a break", () => {
    const { world, live, last } = setup();
    last().open();
    last().push({ type: "rev", rev: 7 });
    last().onmessage({ data: "pong" });
    expect(world.revs).toEqual([1, 7]);

    // The waits grow while it stays away, however long that takes
    for (const wait of [1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]) {
        const count = world.sockets.length;
        last().onclose({ code: 1006 });
        world.advance(wait - 1);
        expect(world.sockets).toHaveLength(count);
        world.advance(1);
        expect(world.sockets).toHaveLength(count + 1);
    }
    last().open();
    expect(world.states.at(-1)).toBe("open");

    live.close();
    expect(last().closed).toBe(true);
    expect(world.timers).toEqual([]);
    expect(world.states.at(-1)).toBe("off");
});

test("a silent socket is dead once a ping goes unanswered", () => {
    const { world, last } = setup();
    last().open();
    const first = last();
    world.advance(PING_MS);
    expect(first.sent).toEqual(["ping"]);
    world.advance(ANSWER_MS - 1);
    first.onmessage({ data: "pong" });
    world.advance(PING_MS + ANSWER_MS);
    expect(first.closed).toBe(true);
    expect(world.states.at(-1)).toBe("waiting");
    world.advance(1000);
    expect(world.sockets).toHaveLength(2);
    // Neither does it wait for ever for a connection
    world.advance(ANSWER_MS);
    expect(last().closed).toBe(true);
});

test("an old server is left alone for some minutes", () => {
    const { world, last } = setup();
    for (let i = 0; i < TRIES; i++) {
        last().onerror({});
        if (i < TRIES - 1) world.advance(5000);
    }
    expect(world.states.at(-1)).toBe("off");
    expect(world.sockets).toHaveLength(TRIES);
    // Looking at the app again does not change that
    world.visible = false;
    world.show();
    world.visible = true;
    world.show();
    world.advance(QUIET_MS - 1);
    expect(world.sockets).toHaveLength(TRIES);
    world.advance(1);
    expect(world.sockets).toHaveLength(TRIES + 1);
});

test("pauses while hidden, and a new network connects at once", () => {
    const { world, last } = setup();
    last().open();
    world.visible = false;
    world.show();
    expect(last().closed).toBe(true);
    world.advance(QUIET_MS);
    world.online();
    expect(world.sockets).toHaveLength(1);
    world.visible = true;
    world.show();
    expect(world.sockets).toHaveLength(2);
    last().open();
    world.online();
    expect(world.sockets[1].closed).toBe(true);
    expect(world.sockets).toHaveLength(3);
});

test("touches are encrypted, thinned out and hold only known fields", async () => {
    const { world, live, last } = setup();
    live.sendTouch(TOUCH); // Not connected: dropped
    last().open();
    live.sendTouch({ ...TOUCH, station: "secret" } as any);
    live.sendTouch({ ...TOUCH, lat: 8 });
    live.sendTouch({ ...TOUCH, lat: 9 });
    await vi.waitFor(() => expect(last().sent).toHaveLength(1));
    world.advance(TOUCH_MS);
    await vi.waitFor(() => expect(last().sent).toHaveLength(2));

    const key = await importKey(KEY);
    const sent = await Promise.all(
        last().sent.map((text) => decryptJson(key, parseTouch(text)!)),
    );
    expect(sent).toEqual([
        { ...TOUCH, clientId: "me" },
        { ...TOUCH, clientId: "me", lat: 9 },
    ]);
});

test("touches arrive in order; my own and unusable ones do not", async () => {
    const { world, last } = setup();
    last().open();
    const key = await importKey(KEY);
    const push = async (value: unknown) =>
        last().push({ type: "touch", blob: await encryptJson(key, value) });
    await push({ ...TOUCH, clientId: "me" });
    await push({ ...TOUCH, clientId: "b", lat: "x" });
    last().push({ type: "touch", blob: "nonsense" });
    for (let lat = 0; lat < 5; lat++) {
        await push({ ...TOUCH, clientId: "b", lat });
    }
    await vi.waitFor(() => expect(world.touches).toHaveLength(5));
    expect(world.touches.map((t) => t.lat)).toEqual([0, 1, 2, 3, 4]);
});

test("the server passes on small touches only, and not too many", () => {
    const touch = (blob: unknown) => JSON.stringify({ type: "touch", blob });
    expect(parseTouch(touch("abc"))).toBe("abc");
    for (const bad of [
        touch(""),
        touch(5),
        touch("not base64!"),
        touch("a".repeat(MAX_TOUCH_BYTES + 1)),
        JSON.stringify({ type: "rev", rev: 5 }),
        "{",
        "null",
        new ArrayBuffer(4),
    ]) {
        expect(parseTouch(bad)).toBeNull();
    }

    let allowance = { left: TOUCH_BURST, at: 0 };
    let passed = 0;
    for (let now = 0; now < 10_000; now += 10) {
        const next = spend(allowance, now);
        if (next) {
            allowance = next;
            passed++;
        }
    }
    expect(passed).toBeGreaterThanOrEqual(TOUCH_BURST + 9 * TOUCH_PER_SECOND);
    expect(passed).toBeLessThanOrEqual(TOUCH_BURST + 10 * TOUCH_PER_SECOND);
});
