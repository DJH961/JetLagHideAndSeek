import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { GameEvent } from "@/lib/share/gameEvents";
import type { LiveOptions, Touch } from "@/lib/share/live";
import type { SyncRequest } from "@/lib/share/types";

// eslint-disable-next-line import-alias/import-alias -- the worker has no alias
import {
    applyChanges,
    parseSyncRequest,
    type StoredEntry,
} from "../worker/src/logic";

vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return { persistentAtom: (_: string, initial: unknown) => atom(initial) };
});

/** One room, with the rules of the real server. */
let server: {
    now: number;
    old: boolean;
    rev: number;
    stored: Map<string, StoredEntry>;
    clients: Map<string, { clientId: string; name: string; seenAt: number }>;
    sockets: Set<LiveOptions & { state: boolean }>;
};

const serve = (request: SyncRequest) => {
    const parsed = parseSyncRequest(JSON.parse(JSON.stringify(request)))!;
    if (server.old) parsed.changes.forEach((c) => delete c.base);
    const result = applyChanges(
        [...server.stored.values()],
        server.rev,
        parsed,
        server.now,
    )!;
    server.rev = result.rev;
    for (const e of result.write) server.stored.set(e.key, e);
    const { clientId, name } = request;
    server.clients.set(clientId, { clientId, name, seenAt: server.now });
    if (result.write.length) {
        for (const s of server.sockets) {
            if (s.clientId !== clientId) s.onRev(server.rev);
        }
    }
    return {
        now: server.now,
        rev: server.rev,
        changes: result.changes,
        clients: [...server.clients.values()],
    };
};

async function newPhone() {
    vi.resetModules();
    vi.stubGlobal("document", undefined);
    const context = await import("@/lib/context");
    const session = await import("@/lib/share/roomSession");
    const events = await import("@/lib/share/gameEvents");
    const crypto = await import("@/lib/share/crypto");
    const { hider } = await import("@/lib/hider");
    const ledger = await import("@/lib/game/ledger");
    const drafting = await import("@/lib/share/drafting");
    const travel = await import("@/components/cards/travel");
    const pins = await import("@/lib/pinMove");
    await import("@/lib/game/undo");
    await import("@/lib/game/draw");
    const { stageOf } = await import("@/lib/share/gameRoom");
    const { questionSchema } = await import("@/maps/schema");

    const timers = new Map<number, { run: () => void; ms: number }>();
    let nextTimer = 0;
    const net = { online: true };
    session.setRoomDeps({
        api: {
            createRoom: async () => ({
                id: "room",
                key: await crypto.exportKey(await crypto.generateKey()),
            }),
            syncRoom: async (_, request) => {
                if (!net.online) throw new Error("offline");
                return serve(request);
            },
        },
        now: () => server.now,
        setTimeout: (run, ms) => {
            timers.set(++nextTimer, { run, ms });
            return nextTimer;
        },
        clearTimeout: (timer) => void timers.delete(timer as number),
        isVisible: () => true,
        onVisibilityChange: () => () => {},
        onOnline: () => () => {},
        openLive: (options) => {
            if (server.old) return { sendTouch: () => {}, close: () => {} };
            const socket = { ...options, state: true };
            server.sockets.add(socket);
            options.onState?.("open");
            return {
                sendTouch: (touch) => {
                    for (const s of server.sockets) {
                        if (s === socket) continue;
                        s.onTouch({ ...touch, clientId: options.clientId });
                    }
                },
                close: () => void server.sockets.delete(socket),
            };
        },
    });
    const seen: GameEvent[] = [];
    events.gameEvent.listen((event) => event && seen.push(event));
    const find = (key: number) =>
        context.questions.get().find((q) => q.key === key);
    return {
        ...context,
        ...session,
        ...drafting,
        ledger,
        travel,
        pins,
        hider,
        seen,
        net,
        timers,
        keys: () => context.questions.get().map((q) => q.key),
        data: (key: number) => find(key)?.data as any,
        stage: (key: number) => find(key) && stageOf(find(key)!),
        waits: () => ledger.waiting.get().map((w) => w.key),
        add: (key: number, id = "radius", data: object = {}) =>
            context.questions.set([
                ...context.questions.get(),
                questionSchema.parse({
                    id,
                    key,
                    data: {
                        lat: 49.6,
                        lng: 6.1,
                        radius: key,
                        unit: "miles",
                        color: "red",
                        answered: false,
                        ...data,
                    },
                }),
            ]),
        role: (role: "seeker" | "hider") =>
            hider.set({ ...hider.get(), enabled: role === "hider" }),
        sync: async () => {
            await session.syncNow();
            // The ledger settles in a microtask, and what it does is sent
            await new Promise((done) => setTimeout(done));
        },
    };
}

type Phone = Awaited<ReturnType<typeof newPhone>>;

const box = () =>
    turf.featureCollection([turf.bboxPolygon([6, 49.5, 6.3, 49.7])]) as any;

/** Syncs a few times around, a second for each. */
const settle = async (...phones: Phone[]) => {
    for (let i = 0; i < 4; i++) {
        for (const phone of phones) {
            server.now += 1000;
            await phone.sync();
        }
    }
};

const startServer = (old: boolean) => {
    server = {
        now: 1_000_000,
        old,
        rev: 0,
        stored: new Map(),
        clients: new Map(),
        sockets: new Set(),
    };
};

async function game(ledgers = true) {
    startServer(server.old);
    const ann = await newPhone();
    ann.polyGeoJSON.set(box());
    for (const key of [1, 2, 3, 4]) ann.add(key);
    ann.startRoomLoop();
    const { id, key } = await ann.startRoom("Ann");
    const join = async (name: string, role: "seeker" | "hider") => {
        const phone = await newPhone();
        phone.role(role);
        phone.startRoomLoop();
        await phone.joinRoom(id, key, name);
        return phone;
    };
    const ben = await join("Ben", "seeker");
    const hal = await join("Hal", "hider");
    if (ledgers) {
        vi.stubGlobal("document", {
            visibilityState: "visible",
            addEventListener: () => {},
            removeEventListener: () => {},
        });
        [ann, ben, hal].forEach((p) => p.ledger.startLedger());
    }
    await settle(ann, ben, hal);
    return { ann, ben, hal, join };
}

const same = (phones: Phone[], read: (phone: Phone) => unknown) => {
    for (const p of phones.slice(1)) expect(read(p)).toEqual(read(phones[0]));
    return expect(read(phones[0]));
};

beforeEach(() => {
    startServer(false);
    vi.spyOn(Date, "now").mockImplementation(() => server.now);
    vi.stubGlobal("fetch", () => {
        throw new Error("No network in tests");
    });
    vi.stubGlobal("WebSocket", () => {
        throw new Error("No network in tests");
    });
});

describe("drafting together", () => {
    it("combines edits of three phones made from the same copy", async () => {
        const { ann, ben, join } = await game(false);
        const cat = await join("Cat", "seeker");
        ann.updateQuestionData(1, { lat: 49.61, lng: 6.11 });
        ben.updateQuestionData(1, { radius: 9 });
        cat.updateQuestionData(1, { color: "blue" });
        await settle(ann, ben, cat);
        same([ann, ben, cat], (p) => p.data(1)).toMatchObject({
            lat: 49.61,
            lng: 6.11,
            radius: 9,
            color: "blue",
        });
        for (const p of [ann, ben, cat]) expect(p.overtaken.get()).toEqual([]);
    });

    it("tells whose edit was replaced, and puts it back", async () => {
        for (const order of [0, 1]) {
            const { ann, ben } = await game(false);
            ann.updateQuestionData(1, { lat: 49.61 });
            server.now += 500;
            ben.updateQuestionData(1, { lat: 49.65 });
            await settle(...(order ? [ann, ben] : [ben, ann]));
            same([ann, ben], (p) => p.data(1).lat).toBe(49.65);
            expect(ben.overtaken.get()).toEqual([]);
            expect(ann.overtaken.get()).toEqual([
                {
                    key: 1,
                    by: "Ben",
                    lost: { lat: 49.61, lng: 6.1 },
                    fields: expect.arrayContaining(["lat", "lng"]),
                },
            ]);
            server.now += 20_000;
            ann.restoreLost(1);
            expect(ann.overtaken.get()).toEqual([]);
            await settle(ann, ben);
            same([ann, ben], (p) => p.data(1).lat).toBe(49.61);
            expect(ben.overtaken.get()).toEqual([]);
        }
    });

    it("sends exactly what was asked, whoever still edits", async () => {
        const { ann, ben, hal } = await game(false);
        ben.updateQuestionData(1, { radius: 9 });
        ann.submitQuestion(1);
        await settle(ann, ben, hal);
        same([ann, ben, hal], (p) => p.data(1).radius).toBe(1);
        expect(ben.overtaken.get()[0]).toMatchObject({ lost: { radius: 9 } });
        // Nothing to put back into
        ben.restoreLost(1);
        await settle(ann, ben, hal);
        expect(hal.data(1).radius).toBe(1);
    });

    it("never offers an aim again once the start was sent", async () => {
        // Moved long before the start, just before it, or not heard of yet
        for (const heard of [true, false]) {
            const { ann, ben, hal } = await game(false);
            ann.add(9, "thermometer", {
                latA: 49.6,
                lngA: 6.1,
                latB: 49.62,
                lngB: 6.1,
                distance: { value: 1, unit: "kilometers" },
            });
            await settle(ann, ben, hal);
            if (heard) {
                ben.updateQuestionData(9, { latB: 49.63, lngB: 6.12 });
                await settle(ben, ann);
                ann.travel.startTravel(9);
            } else {
                ann.travel.startTravel(9);
                server.now += 100;
                ben.updateQuestionData(9, { latB: 49.63, lngB: 6.12 });
            }
            await settle(ann, ben, hal);
            expect(ben.overtaken.get()).toEqual([]);
            ben.restoreLost(9);
            await settle(ben, ann, hal);
            for (const phone of [ann, ben]) {
                const end = phone.travel.endOfTravel(phone.data(9));
                expect(end.known).toBe(false);
            }
        }
    });

    it("says that another seeker added a draft, once", async () => {
        const { ann, ben, hal } = await game(false);
        const told: unknown[] = [];
        for (const p of [ann, ben, hal]) {
            p.arrived.listen((x) => x && told.push(x));
        }
        const copy = ben.copyDraft(2)!;
        expect(ben.keys()).toEqual([1, 2, copy, 3, 4]);
        expect(ben.data(copy)).toMatchObject({ radius: 2, answered: false });
        await settle(ann, ben, hal);
        ann.updateQuestionData(copy, { radius: 5 });
        await settle(ann, ben, hal);
        expect(told).toEqual([{ key: copy, by: "Ben" }]);
        expect(ben.data(2).radius).toBe(2);
        expect(hal.keys()).toEqual([]);
        expect(hal.copyDraft(2)).toBeNull();
    });

    it("combines two agreements on the rules", async () => {
        for (const old of [false, true]) {
            server.old = old;
            const { ann, hal } = await game(false);
            ann.ledger.writeRecords({ "q:rules": { veto: "block" } });
            await settle(ann, hal);
            const set = (p: Phone, change: object) =>
                p.ledger.writeRecords({
                    "q:rules": { ...p.ledger.houseRules.get(), ...change },
                });
            set(ann, { photos: { picked: { a: true } }, undoSeconds: 60 });
            server.now += 500;
            set(hal, { photos: { picked: { b: false } }, veto: "again" });
            await settle(ann, hal);
            const rules = ann.ledger.houseRules.get();
            expect(hal.ledger.houseRules.get()).toEqual(rules);
            // The old server knows only the later of the two
            expect(rules).toMatchObject(
                old
                    ? { veto: "again" }
                    : {
                          veto: "again",
                          undoSeconds: 60,
                          photos: { picked: { a: true, b: false } },
                      },
            );
        }
    });
});

describe("touches", () => {
    it("show a pin another seeker moves, until it is put down", async () => {
        const { ann, ben, hal } = await game(false);
        const heard: Touch[] = [];
        hal.touches.listen((all) => heard.push(...Object.values(all)));
        ann.pins.startPinMove({ key: 1, lat: 49.61, lng: 6.12 });
        ann.pins.dragPin(49.62, 6.13);
        expect(ben.touches.get()).toMatchObject({
            "1:pin": { name: "Ann", key: 1, control: "pin", lat: 49.62 },
        });
        expect(ann.touches.get()).toEqual({});
        ann.pins.commitPinMove();
        // Stays until the new place is here
        expect(Object.keys(ben.touches.get())).toEqual(["1:pin"]);
        await ann.sync();
        await ben.sync();
        // Ann may not be done: her name stays, her pin does not
        const [left] = Object.values(ben.touches.get());
        expect(left).toMatchObject({ name: "Ann", key: 1, control: "pin" });
        expect(left).not.toHaveProperty("lat");
        expect(ben.data(1).lat).toBe(49.62);
        expect(heard).toEqual([]);
        expect(hal.touches.get()).toEqual({});
    });

    it("end when let go, and by themselves", async () => {
        const { ann, ben } = await game(false);
        ann.touch(1, "radius");
        ann.touch(2, "radius");
        expect(Object.keys(ben.touches.get())).toHaveLength(2);
        ann.release(1, "radius");
        expect(Object.keys(ben.touches.get())).toEqual(["2:radius"]);
        vi.useFakeTimers();
        ann.touch(2, "radius");
        vi.advanceTimersByTime(4900);
        expect(Object.keys(ben.touches.get())).toHaveLength(1);
        vi.advanceTimersByTime(200);
        expect(ben.touches.get()).toEqual({});
        vi.useRealTimers();
        vi.spyOn(Date, "now").mockImplementation(() => server.now);
    });

    it("never come from a hider, nor about a question which was sent", async () => {
        const { ann, ben, hal } = await game(false);
        ann.submitQuestion(1);
        await settle(ann, ben, hal);
        const got: Touch[] = [];
        for (const s of server.sockets) {
            const pass = s.onTouch;
            s.onTouch = (t) => {
                got.push(t);
                pass(t);
            };
        }
        hal.touch(1, "pin", { lat: 1, lng: 1 });
        hal.touch(2, "pin", { lat: 1, lng: 1 });
        ann.touch(1, "pin", { lat: 1, lng: 1 });
        expect(got).toEqual([]);
        // It reaches the phone of a hider, encrypted, but goes no further
        ann.touch(2, "pin", { lat: 1, lng: 1 });
        expect(got).toHaveLength(2);
        expect(hal.touches.get()).toEqual({});
        // A seeker who becomes a hider sees none either
        ben.role("hider");
        expect(ben.touches.get()).toEqual({});
    });
});

describe("the phone of a hider", () => {
    it("shows and takes along nothing of what seekers plan", async () => {
        const { ann, ben, hal } = await game();
        const shown: string[] = [];
        const watch = () =>
            shown.push(
                JSON.stringify([
                    hal.questions.get(),
                    hal.ledger.records.get(),
                    hal.ledger.waiting.get(),
                    hal.ledger.queue.get(),
                    hal.touches.get(),
                    hal.overtaken.get(),
                    hal.arrived.get(),
                    hal.ledger.movedBack.get(),
                    hal.gameRecordsFor("hider"),
                ]),
            );
        for (const store of [
            hal.questions,
            hal.room,
            hal.touches,
            hal.overtaken,
            hal.arrived,
            hal.ledger.waiting,
        ]) {
            store.listen(watch);
        }
        ann.ledger.ask({ key: 1 });
        await settle(ann, ben, hal);
        ann.ledger.askPhoto("photo:secret", "SECRET");
        ben.ledger.ask({ key: 2 });
        ben.ledger.writeRecords({
            "q:queue": {
                key: 0.5,
                photo: { subject: "photo:secret", label: "SECRET" },
            },
        });
        ann.updateQuestionData(3, { lat: 49.654321 });
        ann.touch(3, "SECRET", { lat: 49.654321, lng: 6 });
        ben.updateQuestionData(3, { lat: 49.643212 });
        ben.copyDraft(3);
        await settle(ann, ben, hal);
        watch();
        expect(ann.waits()).toHaveLength(3);
        expect(hal.keys()).toEqual([1]);
        expect(shown.length).toBeGreaterThan(3);
        expect(shown.join()).not.toMatch(/SECRET|49\.65432|49\.64321|q:wait/);

        // But a thermometer under way is told
        ann.ledger.writeRecords({
            "q:travel-4": {
                key: 4,
                from: { lat: 49.6, lng: 6.1 },
                distance: { value: 1, unit: "kilometers" },
                at: server.now,
            },
        });
        await settle(ann, hal);
        expect(hal.ledger.travels.get()).toHaveLength(1);

        // A seeker who becomes a hider sees no more of it either
        ben.role("hider");
        expect(ben.ledger.waiting.get()).toEqual([]);
        expect(JSON.stringify(ben.ledger.records.get())).not.toMatch(/SECRET/);
        expect(JSON.stringify(ben.gameRecordsFor("hider"))).not.toMatch(
            /SECRET|q:wait/,
        );
    });
});

describe("speed", () => {
    const soonest = (p: Phone) =>
        Math.min(...[...p.timers.values()].map((t) => t.ms));

    it("sends drafts after 200 ms and hears of others at once", async () => {
        const { ann, ben, hal } = await game(false);
        ann.updateQuestionData(1, { radius: 9 });
        expect(soonest(ann)).toBe(200);
        await ann.sync();
        expect([soonest(ben), soonest(hal)]).toEqual([0, 0]);
        ann.submitQuestion(1);
        expect(soonest(ann)).toBe(0);
    });

    it("asks every second for drafts without a live connection", async () => {
        server.old = true;
        const { ann, ben, hal } = await game(false);
        server.now += 60_000;
        await settle(ann, ben, hal);
        expect(soonest(ben)).toBe(10_000);
        ann.updateQuestionData(1, { radius: 9 });
        expect(soonest(ann)).toBe(1000);
        await settle(ann, ben, hal);
        expect([soonest(ann), soonest(ben)]).toEqual([1000, 1000]);
        expect(soonest(hal)).toBeGreaterThan(1000);
        server.now += 30_000;
        await settle(ann, ben);
        expect(soonest(ben)).toBeGreaterThan(1000);
    });

    it("closes the connection on leaving", async () => {
        const { ann } = await game(false);
        expect(server.sockets.size).toBe(3);
        ann.leaveRoom();
        expect(server.sockets.size).toBe(2);
    });
});

describe.each([false, true])("asking together, old server: %s", (old) => {
    beforeEach(() => void (server.old = old));

    /** Answers what is open and lets everyone hear of it. */
    const answer = async (key: number, hal: Phone, ...others: Phone[]) => {
        server.now += 4000;
        hal.ledger.reply(key, "answered", { patch: { within: false } });
        await settle(hal, ...others);
    };

    it("keeps a list in the order both seekers gave it", async () => {
        const { ann, ben, hal } = await game();
        ann.submitQuestion(1);
        await settle(ann, ben, hal);
        expect(ann.ledger.ask({ key: 2 })).toBe("queued");
        await settle(ann, ben);
        expect(ben.ledger.ask({ key: 3 })).toBe("queued");
        expect(ben.ledger.askPhoto("photo:tree", "A tree")).toBe("queued");
        await settle(ann, ben, hal);
        const [, , photo] = ann.waits();
        same([ann, ben], (p) => p.waits()).toEqual([2, 3, photo]);
        expect(ann.ledger.queue.get()).toMatchObject({ key: 2, by: "Ann" });
        expect(hal.ledger.waiting.get()).toEqual([]);

        // Two move different ones at once
        ann.ledger.moveWaiting(photo, -1);
        await settle(ann, ben);
        expect(ben.waits()).toEqual([2, photo, 3]);
        ben.ledger.moveWaiting(2, 1);
        ann.ledger.unqueue(3);
        await settle(ann, ben);
        same([ann, ben], (p) => p.waits()).toEqual([photo, 2]);
        ann.ledger.moveWaiting(photo, -1);
        expect(ann.waits()).toEqual([photo, 2]);

        await answer(1, hal, ann, ben);
        same([ann, ben, hal], (p) => p.ledger.asks.get().length).toBe(2);
        expect(ann.ledger.asks.get()[1].subject).toBe("photo:tree");
        same([ann, ben], (p) => p.waits()).toEqual([2]);
    });

    it("sends one when two phones settle at once, then holds a minute", async () => {
        const { ann, ben, hal } = await game();
        ann.submitQuestion(1);
        await settle(ann, ben, hal);
        for (const key of [2, 3]) ann.ledger.ask({ key });
        await settle(ann, ben, hal);
        server.now += 4000;
        hal.ledger.reply(1, "cannot");
        await hal.sync();
        // Both hear of it before either has sent anything
        await Promise.all([ann.sync(), ben.sync()]);
        await settle(ben, ann, hal);
        same([ann, ben, hal], (p) =>
            p.ledger.asks.get().map((a) => a.key),
        ).toEqual([1, 2]);
        expect(hal.seen.filter((e) => e.type === "submitted")).toEqual([
            { type: "submitted", key: 1 },
            { type: "submitted", key: 2 },
        ]);
        await answer(2, hal, ann, ben);
        same([ann, ben], (p) => p.waits()).toEqual([3]);
        expect(ann.stage(3)).toBe("draft");
        expect(ann.ledger.queueWaitsUntil()).not.toBeNull();
        server.now += 60_000;
        // Wakes up by itself on the phone
        ann.ledger.writeRecords({ "q:check": 1 });
        await settle(ann, ben, hal);
        expect(hal.keys()).toEqual([1, 2, 3]);
    });

    it("still asks what an older version left waiting, and first", async () => {
        const { ann, ben, hal } = await game();
        ann.submitQuestion(1);
        await settle(ann, ben, hal);
        ann.ledger.ask({ key: 2 });
        ben.ledger.writeRecords({ "q:queue": { key: 3 } });
        await settle(ann, ben);
        same([ann, ben], (p) => p.waits()).toEqual([3, 2]);
        ann.ledger.moveWaiting(3, 1);
        await settle(ann, ben);
        same([ann, ben], (p) => p.waits()).toEqual([2, 3]);
        ann.ledger.unqueue();
        expect(ann.waits()).toEqual([3]);
    });

    it("keeps the first of two asked at once; hiders see only that", async () => {
        const { ann, ben, hal } = await game();
        const moved: unknown[] = [];
        ann.ledger.movedBack.listen((x) => moved.push(["Ann", x]));
        ben.ledger.movedBack.listen((x) => moved.push(["Ben", x]));
        ann.ledger.ask({ key: 1 });
        server.now += 300;
        ben.ledger.ask({ key: 2 });
        // The later one gets there first
        await ben.net;
        await Promise.all([ann.syncNow(), ben.syncNow()]);
        await hal.sync();
        expect(hal.keys()).toEqual([1]);
        await settle(ann, ben, hal);
        same([ann, ben], (p) => [p.stage(1), p.stage(2)]).toEqual([
            "submitted",
            "draft",
        ]);
        same([ann, ben], (p) => p.waits()).toEqual([2]);
        expect(ann.ledger.queue.get()).toMatchObject({ by: "Ben", first: 1 });
        expect(moved.sort()).toEqual([
            ["Ann", { key: 2, first: 1 }],
            ["Ben", { key: 2, first: 1 }],
        ]);
        expect(hal.keys()).toEqual([1]);
        expect(hal.seen).toEqual([{ type: "submitted", key: 1 }]);
        expect(hal.ledger.unasked.get()).toEqual([]);

        await answer(1, hal, ann, ben);
        expect(hal.keys()).toEqual([1, 2]);
        expect(hal.seen.at(-1)).toEqual({ type: "submitted", key: 2 });
        same([ann, ben], (p) => p.waits()).toEqual([]);
        expect(moved).toHaveLength(2);
    });

    it("lets an answer decide which one stays", async () => {
        const { ann, ben, hal } = await game();
        ann.net.online = false;
        ann.ledger.ask({ key: 1 });
        server.now += 300;
        ben.ledger.ask({ key: 2 });
        await settle(ben, hal);
        expect(hal.keys()).toEqual([2]);
        hal.ledger.reply(2, "answered", {
            atDeadline: true,
            patch: { within: false },
        });
        await hal.sync();
        ann.net.online = true;
        await settle(ann, ben, hal);
        same([ann, ben], (p) => [p.stage(1), p.stage(2)]).toEqual([
            "draft",
            "submitted",
        ]);
        same([ann, ben], (p) => p.waits()).toEqual([1]);
        expect(hal.keys()).toEqual([2]);
    });

    it("counts photo questions, which wait under a new key", async () => {
        const { ann, ben, hal } = await game();
        ann.ledger.ask({ key: 1 });
        server.now += 300;
        ben.ledger.askPhoto("photo:tree", "A tree");
        await Promise.all([ann.syncNow(), ben.syncNow()]);
        await hal.sync();
        expect(hal.ledger.asks.get().map((a) => a.key)).toEqual([1]);
        await settle(ann, ben, hal);
        same([ann, ben, hal], (p) =>
            p.ledger.asks.get().map((a) => a.key),
        ).toEqual([1]);
        same([ann, ben], (p) => p.waits()).toHaveLength(1);
        expect(hal.seen).toEqual([{ type: "submitted", key: 1 }]);
        await answer(1, hal, ann, ben);
        same([ann, ben, hal], (p) =>
            p.ledger.asks.get().map((a) => a.label),
        ).toHaveLength(2);
        expect(hal.seen.filter((e) => e.type === "submitted")).toHaveLength(2);
        expect(ann.waits()).toEqual([]);
        // And its answer counts
        const photo = hal.ledger.asks.get()[1].key;
        await answer(photo, hal, ann, ben);
        expect(ann.ledger.replyOf(photo)).toBeDefined();
    });

    it("sends the end of a thermometer again, not its start", async () => {
        const { ann, ben, hal } = await game();
        ann.add(9, "thermometer", {
            latA: 49.6,
            lngA: 6.1,
            latB: 49.62,
            lngB: 6.1,
            distance: { value: 1, unit: "kilometers" },
        });
        expect(ann.travel.startTravel(9)).toBe(true);
        ann.updateQuestionData(9, { latB: 49.615, lngB: 6.1 });
        await settle(ann, ben, hal);
        ben.ledger.ask({ key: 1 });
        server.now += 300;
        expect(ann.travel.sendEnd(9)).toBe(true);
        await Promise.all([ann.syncNow(), ben.syncNow()]);
        await settle(hal, ann, ben);
        expect(hal.keys()).toEqual([1]);
        same([ann, ben], (p) => p.waits()).toEqual([9]);
        await answer(1, hal, ann, ben);
        expect(hal.keys()).toEqual([1, 9]);
        expect(hal.data(9)).toMatchObject({ latA: 49.6, latB: 49.615 });
        expect(ann.travel.travelOf(9)).toBeUndefined();
    });

    it("asks a drawn question before one asked meanwhile", async () => {
        const { ann, ben, hal } = await game();
        ann.ledger.ask({ key: 1 });
        await settle(ann, ben, hal);
        server.now += 4000;
        const at = server.now;
        const drawn = (key: number) => ({
            "q:reply-1": {
                key: 1,
                outcome: "randomize",
                at,
                revealAt: at,
                seed: 1,
            },
            "q:draw-1_x": { from: 1, reply: at, at, by: "x", key },
            "q:drawdone-1": { reply: at, key },
        });
        hal.ledger.writeRecords(drawn(3));
        await hal.sync();
        // Ann's phone asks what was drawn, before it hears of Ben
        await ann.sync();
        ben.submitQuestion(2);
        const sent = ben.syncNow();
        server.now += 300;
        ann.submitQuestion(3);
        await sent;
        await settle(ann, ben, hal);
        same([ann, ben], (p) => [p.stage(2), p.stage(3)]).toEqual([
            "draft",
            "submitted",
        ]);
        same([ann, ben], (p) => p.waits()).toEqual([2]);
        expect(hal.keys()).not.toContain(2);
    });

    it("lets a hider who asks for absent seekers do so one by one", async () => {
        const { ann, hal, join } = await game();
        const ida = await join("Ida", "hider");
        vi.stubGlobal("document", {
            visibilityState: "visible",
            addEventListener: () => {},
        });
        ida.ledger.startLedger();
        ann.leaveRoom();
        hal.ledger.writeRecords({
            "q:solo": { absent: "seekers", by: "Hal", at: server.now },
        });
        await settle(hal, ida);
        for (const [phone, key] of [
            [hal, 11],
            [ida, 12],
        ] as const) {
            phone.add(key);
            const draft = phone.questions.get().find((q) => q.key === key)!;
            expect(phone.askForSeekers(draft)).toBe(true);
            server.now += 300;
        }
        await Promise.all([hal.syncNow(), ida.syncNow()]);
        await settle(hal, ida);
        same([hal, ida], (p) => p.ledger.asks.get().map((a) => a.key)).toEqual([
            11,
        ]);
        await answer(11, hal, ida);
        same([hal, ida], (p) => p.ledger.asks.get().map((a) => a.key)).toEqual([
            11, 12,
        ]);
        expect(hal.seen).toContainEqual({ type: "submitted", key: 12 });
    });
});
