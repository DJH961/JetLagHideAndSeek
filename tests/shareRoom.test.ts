import { expect, test } from "vitest";

import {
    applyResponse,
    createRoomState,
    outgoingChanges,
    type PlainEntry,
    type RoomRecords,
    type RoomState,
    trackLocal,
} from "@/lib/share/room";

import { applyChanges, type StoredEntry } from "../worker/src/logic";

/** The real server rules, storing values instead of encrypted blobs. */
class Server {
    now = 1_000_000;
    rev = 0;
    stored = new Map<string, StoredEntry>();

    sync(since: number, changes: PlainEntry[]) {
        const result = applyChanges(
            [...this.stored.values()],
            this.rev,
            {
                since,
                changes: changes.map(({ value, ...e }) => ({
                    ...e,
                    blob: value === null ? null : JSON.stringify(value),
                })),
            },
            this.now,
        )!;
        this.rev = result.rev;
        for (const e of result.write) this.stored.set(e.key, e);
        return {
            now: this.now,
            rev: this.rev,
            changes: result.changes.map(({ blob, ...e }) => ({
                ...e,
                value: blob === null ? null : JSON.parse(blob),
            })),
        };
    }
}

class Phone {
    state: RoomState;
    local: RoomRecords = {};

    constructor(
        private server: Server,
        id: string,
        private skew = 0,
    ) {
        this.state = createRoomState(id);
    }

    get clock() {
        return this.server.now + this.skew;
    }

    edit(key: string, value: unknown) {
        this.server.now += 1000;
        if (value === null) delete this.local[key];
        else this.local[key] = value;
        this.state = trackLocal(this.state, this.local, this.clock);
    }

    /** Returns a function that delivers the response. */
    send() {
        const sent = outgoingChanges(this.state);
        const response = this.server.sync(this.state.rev, sent);
        return () => {
            const result = applyResponse(
                this.state,
                this.local,
                sent,
                response,
                this.clock,
            );
            this.state = result.state;
            this.local = result.records;
        };
    }

    sync() {
        this.send()();
    }
}

function setup(skewA = 0, skewB = 0) {
    const server = new Server();
    const a = new Phone(server, "a", skewA);
    const b = new Phone(server, "b", skewB);
    a.sync();
    b.sync();
    return { server, a, b };
}

/** Syncs until both phones have seen everything. */
function settle(...phones: Phone[]) {
    for (let i = 0; i < 2; i++) phones.forEach((p) => p.sync());
    for (const p of phones) {
        expect(p.local).toEqual(phones[0].local);
        expect(outgoingChanges(p.state)).toEqual([]);
    }
}

test("add, edit and delete reach the other phone", () => {
    const { a, b } = setup();

    a.edit("q:1", { v: 1 });
    a.sync();
    b.sync();
    expect(b.local).toEqual({ "q:1": { v: 1 } });

    b.edit("q:1", { v: 2 });
    b.sync();
    a.sync();
    expect(a.local).toEqual({ "q:1": { v: 2 } });

    a.edit("q:1", null);
    a.sync();
    b.sync();
    expect(b.local).toEqual({});
    settle(a, b);
});

test("offline edits of different questions are both kept", () => {
    const { a, b } = setup();

    a.edit("q:1", "a");
    b.edit("q:2", "b");
    settle(a, b);
    expect(a.local).toEqual({ "q:1": "a", "q:2": "b" });
});

test("offline edits of the same question: newest wins in any order", () => {
    for (const order of [0, 1]) {
        const { a, b } = setup();
        a.edit("q:1", "older");
        b.edit("q:1", "newer");
        settle(...(order ? [a, b] : [b, a]));
        expect(a.local).toEqual({ "q:1": "newer" });
    }
});

test("delete versus edit", () => {
    for (const deleteLast of [true, false]) {
        const { a, b } = setup();
        a.edit("q:1", "start");
        settle(a, b);

        if (!deleteLast) a.edit("q:1", null);
        b.edit("q:1", "changed");
        if (deleteLast) a.edit("q:1", null);
        settle(a, b);
        expect(b.local).toEqual(deleteLast ? {} : { "q:1": "changed" });
    }
});

test("wrong phone clocks do not decide who wins", () => {
    const hour = 3_600_000;
    const { a, b } = setup(hour, -hour);

    a.edit("q:1", "older");
    b.edit("q:1", "newer");
    settle(a, b);
    expect(a.local).toEqual({ "q:1": "newer" });

    // And an edit of a received value always beats it.
    a.edit("q:1", "newest");
    settle(b, a);
    expect(b.local).toEqual({ "q:1": "newest" });
});

test("a poll does not revert a pending edit", () => {
    const { a, b } = setup();
    a.edit("q:1", "first");
    settle(a, b);

    const poll = a.send();
    a.edit("q:1", "second");
    a.edit("q:2", "added");
    poll();
    expect(a.local).toEqual({ "q:1": "second", "q:2": "added" });
    settle(a, b);
    expect(b.local).toEqual({ "q:1": "second", "q:2": "added" });
});

test("an edit made while the previous one is in flight wins", () => {
    const { a, b } = setup();
    a.edit("q:1", "first");

    const deliver = a.send();
    a.edit("q:1", "second");
    deliver();
    expect(a.local).toEqual({ "q:1": "second" });
    settle(a, b);
    expect(b.local).toEqual({ "q:1": "second" });
});

test("a lost response is harmless", () => {
    const { a, b } = setup();
    a.edit("q:1", "value");
    a.send();
    settle(a, b);
    expect(b.local).toEqual({ "q:1": "value" });
});

test("joining with no local records takes over the room", () => {
    const server = new Server();
    const a = new Phone(server, "a");
    a.edit("area", { name: "Luxembourg" });
    a.sync();
    a.sync();

    const b = new Phone(server, "b");
    b.sync();
    expect(b.local).toEqual({ area: { name: "Luxembourg" } });
    expect(outgoingChanges(b.state)).toEqual([]);
});
