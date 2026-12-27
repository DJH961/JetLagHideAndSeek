import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SyncRequest } from "@/lib/share/types";

// eslint-disable-next-line import-alias/import-alias -- the worker has no alias
import { applyChanges, type StoredEntry } from "../worker/src/logic";

// Each simulated phone has its own storage.
vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return {
        persistentAtom: (name: string, initial: unknown, options: any = {}) => {
            const disk: Map<string, string> = (globalThis as any).disk;
            const saved = disk.get(name);
            const decode = options.decode ?? ((x: string) => x);
            const encode = options.encode ?? ((x: string) => x);
            const store = atom(saved === undefined ? initial : decode(saved));
            store.listen((value) => void disk.set(name, encode(value)));
            return store;
        },
    };
});

let serverTime = 0;
let rooms: Map<string, { rev: number; stored: Map<string, StoredEntry> }>;
let names: Map<string, string>;
let syncs = 0;

async function newPhone(disk = new Map<string, string>(), skew = 0) {
    vi.resetModules();
    (globalThis as any).disk = disk;
    const context = await import("@/lib/context");
    const session = await import("@/lib/share/roomSession");
    const map = await import("@/lib/share/mapState");
    const api = await import("@/lib/share/api");
    const { questionSchema } = await import("@/maps/schema");

    const net = { online: true };
    const timers = new Map<number, { run: () => void; ms: number }>();
    let nextTimer = 0;
    const events = { visible: true, visibility: () => {}, online: () => {} };
    session.setRoomDeps({
        api: {
            createRoom: async () => {
                const { exportKey, generateKey } = await import(
                    "@/lib/share/crypto"
                );
                const id = `room${rooms.size}`;
                rooms.set(id, { rev: 0, stored: new Map() });
                return { id, key: await exportKey(await generateKey()) };
            },
            syncRoom: async (id: string, req: SyncRequest) => {
                syncs++;
                if (!net.online) throw new api.ShareError("offline");
                const room = rooms.get(id);
                if (!room) throw new api.ShareNotFoundError();
                const result = applyChanges(
                    [...room.stored.values()],
                    room.rev,
                    req,
                    serverTime,
                )!;
                room.rev = result.rev;
                for (const e of result.write) room.stored.set(e.key, e);
                names.set(req.clientId, req.name);
                return {
                    now: serverTime,
                    rev: room.rev,
                    changes: result.changes,
                    clients: [...names].map(([clientId, name]) => ({
                        clientId,
                        name,
                        seenAt: serverTime,
                    })),
                };
            },
        },
        now: () => serverTime + skew,
        setTimeout: (run, ms) => {
            timers.set(++nextTimer, { run, ms });
            return nextTimer;
        },
        clearTimeout: (timer) => void timers.delete(timer as number),
        isVisible: () => events.visible,
        onVisibilityChange: (f) => ((events.visibility = f), () => {}),
        onOnline: (f) => ((events.online = f), () => {}),
    });

    const add = (key: number, radius = 3) =>
        context.questions.set([
            ...context.questions.get(),
            questionSchema.parse({
                id: "radius",
                key,
                data: { lat: 49.6, lng: 6.1, radius, unit: "miles" },
            }),
        ]);
    const sync = async () => {
        serverTime += 1000;
        await session.syncNow();
    };
    return {
        ...context,
        ...session,
        ...map,
        disk,
        net,
        timers,
        events,
        add,
        sync,
        delays: () => [...timers.values()].map((t) => t.ms),
        keys: () => context.questions.get().map((q) => q.key),
        edit: (key: number, radius: number) => {
            serverTime += 1000;
            context.updateQuestionData(key, { radius });
        },
        radius: (key: number) =>
            (context.questions.get().find((q) => q.key === key)?.data as any)
                ?.radius,
    };
}

const box = () =>
    turf.featureCollection([turf.bboxPolygon([6, 49.5, 6.3, 49.7])]) as any;

async function pair(skew = 0) {
    const a = await newPhone();
    a.polyGeoJSON.set(box());
    a.add(1);
    a.hidingRadius.set(2);
    a.startRoomLoop();
    const { id, key } = await a.startRoom("Ann");
    const b = await newPhone(new Map(), skew);
    b.add(99);
    b.startRoomLoop();
    await b.joinRoom(id, key, "Bob");
    return { a, b, id, key };
}

beforeEach(() => {
    serverTime = 1_000_000;
    rooms = new Map();
    names = new Map();
});

describe("live room", () => {
    it("joins, replacing the map, and can undo", async () => {
        const { a, b } = await pair();
        expect(b.keys()).toEqual([1]);
        expect(b.hidingRadius.get()).toBe(2);
        expect(b.polyGeoJSON.get()).toEqual(a.polyGeoJSON.get());
        await b.sync();
        expect(b.roomStatus.get().state).toBe("live");
        expect(b.roomStatus.get().clients.map((c) => c.name)).toEqual([
            "Ann",
            "Bob",
        ]);

        expect(b.undoReplace()).toBe(true);
        expect(b.keys()).toEqual([99]);
        expect(b.room.get()).toBeNull();
        expect(b.roomStatus.get().state).toBe("off");
    });

    it("does not echo remote updates", async () => {
        const { a, b, id } = await pair();
        await a.sync();
        await b.sync();
        const rev = rooms.get(id)!.rev;
        a.edit(1, 4);
        await a.sync();
        await b.sync();
        await b.sync();
        await a.sync();
        expect(b.radius(1)).toBe(4);
        expect(rooms.get(id)!.rev).toBe(rev + 1);
    });

    it("merges concurrent changes, keeping personal fields", async () => {
        const { a, b } = await pair();
        b.updateQuestionData(1, { collapsed: true });
        a.add(2);
        b.add(3);
        a.edit(1, 5);
        await a.sync();
        await b.sync();
        await a.sync();
        expect(a.keys().sort()).toEqual([1, 2, 3]);
        expect(b.keys().sort()).toEqual([1, 2, 3]);
        expect(b.radius(1)).toBe(5);
        expect((b.questions.get()[0].data as any).collapsed).toBe(true);
        expect((a.questions.get()[0].data as any).collapsed).toBe(false);

        a.questions.set(a.questions.get().filter((q) => q.key !== 2));
        await a.sync();
        await b.sync();
        expect(b.keys().sort()).toEqual([1, 3]);
    });

    it("catches up after being offline, whatever the clock says", async () => {
        const { a, b } = await pair(-600_000);
        b.net.online = false;
        b.edit(1, 7);
        await b.sync();
        expect(b.roomStatus.get().state).toBe("offline");
        a.edit(1, 8); // Later than b's edit
        a.add(2);
        await a.sync();
        b.net.online = true;
        await b.sync();
        expect(b.radius(1)).toBe(8);
        expect(b.keys()).toContain(2);

        b.edit(1, 9);
        await b.sync();
        await a.sync();
        expect(a.radius(1)).toBe(9);
    });

    it("keeps an edit made while syncing", async () => {
        const { a, b } = await pair();
        a.edit(1, 4);
        await a.sync();
        const flight = b.sync();
        b.edit(1, 6);
        await flight;
        expect(b.radius(1)).toBe(6);
        await b.sync();
        await a.sync();
        expect(a.radius(1)).toBe(6);
    });

    it("survives a reload, including offline edits", async () => {
        const { a, b } = await pair();
        b.net.online = false;
        b.edit(1, 6);
        const again = await newPhone(b.disk);
        expect(again.radius(1)).toBe(6);
        again.startRoomLoop();
        await again.sync();
        await a.sync();
        expect(a.radius(1)).toBe(6);
    });

    it("skips records it cannot use without deleting them", async () => {
        const { a, b, id, key } = await pair();
        const { encryptJson, importKey } = await import("@/lib/share/crypto");
        const room = rooms.get(id)!;
        const put = async (name: string, blob: string) =>
            room.stored.set(name, {
                key: name,
                blob,
                updatedAt: serverTime,
                clientId: "zz",
                rev: ++room.rev,
            });
        await put(
            "q:5",
            await encryptJson(await importKey(key), { id: "new" }),
        );
        await put("q:6", "AAAA");
        await b.sync();
        await b.sync();
        await a.sync();
        expect(b.roomStatus.get().state).toBe("live");
        expect(b.keys()).toEqual([1]);
        expect(room.stored.get("q:5")!.clientId).toBe("zz");
        expect(room.stored.get("q:5")!.blob).not.toBeNull();
    });

    it("rejects a wrong key or room without touching the map", async () => {
        const { id } = await pair();
        const c = await newPhone();
        c.add(50);
        await expect(c.joinRoom(id, "A".repeat(22), "Cy")).rejects.toThrow(
            "key",
        );
        await expect(c.joinRoom("nope", "A".repeat(22), "Cy")).rejects.toThrow(
            "expired",
        );
        expect(c.keys()).toEqual([50]);
        expect(c.room.get()).toBeNull();
    });

    it("leaves keeping the map, and also when opening another", async () => {
        const { a, b, id } = await pair();
        b.leaveRoom();
        expect(b.keys()).toEqual([1]);
        expect(b.timers.size).toBe(0);

        const rev = rooms.get(id)!.rev;
        a.replaceMap(a.parseMapState(box()));
        await a.sync();
        expect(a.room.get()).toBeNull();
        expect(rooms.get(id)!.rev).toBe(rev);
    });

    it("stops at 404 but keeps the map", async () => {
        const { a } = await pair();
        rooms.clear();
        await a.sync();
        expect(a.roomStatus.get().state).toBe("gone");
        expect(a.keys()).toEqual([1]);
        expect(a.timers.size).toBe(0);
        const before = syncs;
        a.events.online();
        a.add(2);
        expect(a.timers.size).toBe(0);
        expect(syncs).toBe(before);
    });

    it("polls, debounces, backs off and pauses while hidden", async () => {
        const { a } = await pair();
        await a.sync();
        // Quicker for two minutes after a change
        expect(a.delays()).toEqual([5000]);
        serverTime += 2 * 60_000;
        await a.sync();
        expect(a.delays()).toEqual([10_000]);
        a.add(2);
        expect(a.delays()).toEqual([1000]);

        a.net.online = false;
        // Something is unsent, so it never waits long
        for (const delay of [10_000, 15_000, 15_000]) {
            await a.sync();
            expect(a.delays()).toEqual([delay]);
        }
        a.net.online = true;
        a.events.online();
        expect(a.delays()).toEqual([0]);

        a.events.visible = false;
        a.events.visibility();
        expect(a.timers.size).toBe(0);
        a.events.visible = true;
        a.events.visibility();
        expect(a.delays()).toEqual([0]);
        a.stopRoomLoop();
        expect(a.timers.size).toBe(0);
    });
});

describe("what is not sent yet", () => {
    it("is told apart, and retried after 15 s at the latest", async () => {
        const { a } = await pair();
        const { deliveryOf } = await import("@/lib/share/delivery");
        const sent = () =>
            deliveryOf(
                !!a.room.get()!.state.records["q:reply-1"]?.pending,
                a.roomStatus.get().state,
            );
        await a.sync();
        a.net.online = false;
        await a.sync();
        await a.sync();
        await a.sync();
        expect(a.delays()).toEqual([40_000]);

        a.publishRecords({ "q:reply-1": { key: 1 } });
        expect(a.delays()).toEqual([15_000]);
        expect(sent()).toBe("unsent");
        await a.sync();
        expect(a.delays()).toEqual([15_000]);

        a.net.online = true;
        await a.sync();
        expect(sent()).toBe("sent");
    });
});
