import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { GameEvent } from "@/lib/share/gameEvents";
import type { SyncRequest } from "@/lib/share/types";

// eslint-disable-next-line import-alias/import-alias -- the worker has no alias
import {
    applyChanges,
    type Client,
    shouldWritePresence,
    type StoredEntry,
    visibleClients,
} from "../worker/src/logic";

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
let rooms: Map<
    string,
    {
        rev: number;
        stored: Map<string, StoredEntry>;
        clients: Map<string, Client>;
    }
>;

/** The in-memory server, with the rules of the real one. */
function serve(id: string, request: SyncRequest) {
    const room = rooms.get(id)!;
    const result = applyChanges(
        [...room.stored.values()],
        room.rev,
        request,
        serverTime,
    )!;
    room.rev = result.rev;
    for (const e of result.write) room.stored.set(e.key, e);
    const seen = room.clients.get(request.clientId)?.seenAt;
    if (shouldWritePresence(seen, serverTime)) {
        room.clients.set(request.clientId, {
            clientId: request.clientId,
            name: request.name,
            seenAt: serverTime,
        });
    }
    return {
        now: serverTime,
        rev: room.rev,
        changes: result.changes,
        clients: visibleClients([...room.clients.values()], serverTime),
    };
}

async function newPhone(disk = new Map<string, string>()) {
    vi.resetModules();
    (globalThis as any).disk = disk;
    const context = await import("@/lib/context");
    const session = await import("@/lib/share/roomSession");
    const game = await import("@/lib/share/gameRoom");
    const events = await import("@/lib/share/gameEvents");
    const location = await import("@/lib/share/seekerLocation");
    const crypto = await import("@/lib/share/crypto");
    const { hider } = await import("@/lib/hider");
    const ledger = await import("@/lib/game/ledger");
    const undo = await import("@/lib/game/undo");
    const sending = await import("@/lib/game/sending");
    const handshake = await import("@/lib/share/handshake");
    const rules = await import("@/lib/game/clock");
    const { questionSchema } = await import("@/maps/schema");

    const net = { online: true, deaf: false };
    const timers = new Map<number, { run: () => void; ms: number }>();
    let nextTimer = 0;
    session.setRoomDeps({
        api: {
            createRoom: async () => {
                const id = `room${rooms.size}`;
                rooms.set(id, {
                    rev: 0,
                    stored: new Map(),
                    clients: new Map(),
                });
                const key = await crypto.exportKey(await crypto.generateKey());
                return { id, key };
            },
            syncRoom: async (id, request) => {
                if (!net.online) throw new Error("offline");
                const answer = serve(id, request);
                if (net.deaf) throw new Error("the answer got lost");
                return answer;
            },
        },
        now: () => serverTime,
        setTimeout: (run, ms) => {
            timers.set(++nextTimer, { run, ms });
            return nextTimer;
        },
        clearTimeout: (timer) => void timers.delete(timer as number),
        isVisible: () => true,
        onVisibilityChange: () => () => {},
        onOnline: () => () => {},
    });

    const gps = {
        watching: null as null | PositionCallback,
        watchPosition: (success: PositionCallback) => {
            gps.watching = success;
            return 1;
        },
        clearWatch: () => void (gps.watching = null),
        getCurrentPosition: () => {},
    };
    location.setLocationDeps({
        geolocation: () => gps as unknown as Geolocation,
        now: () => serverTime,
    });

    const seen: GameEvent[] = [];
    events.gameEvent.listen((event) => event && seen.push(event));

    const find = (key: number) =>
        context.questions.get().find((q) => q.key === key);
    return {
        ...context,
        ...session,
        ...game,
        ...location,
        ledger,
        undo,
        sending,
        sendings: handshake.sendings,
        clock: rules,
        hider,
        gps,
        net,
        timers,
        disk,
        seen,
        keys: () => context.questions.get().map((q) => q.key),
        data: (key: number) => find(key)?.data as any,
        add: (key: number) =>
            context.questions.set([
                ...context.questions.get(),
                questionSchema.parse({
                    id: "radius",
                    key,
                    data: {
                        lat: 49.6,
                        lng: 6.1,
                        radius: 3,
                        unit: "miles",
                        answered: false,
                    },
                }),
            ]),
        role: (role: "seeker" | "hider") =>
            hider.set({ ...hider.get(), enabled: role === "hider" }),
        fix: (lat: number, lng = 6.1, accuracy = 10) =>
            gps.watching?.({
                coords: { latitude: lat, longitude: lng, accuracy },
            } as GeolocationPosition),
        /** Takes 100 ms. */
        sync: async () => {
            serverTime += 100;
            await session.syncNow();
            // What the ledger does then
            await Promise.resolve();
        },
        ask: (key: number) => ledger.askOf(key)!,
        undoLeft: (key: number) => undo.askUndoLeft(key),
        mark: (name: string) => ledger.records.get()[name] as any,
    };
}

type Phone = Awaited<ReturnType<typeof newPhone>>;

const box = () =>
    turf.featureCollection([turf.bboxPolygon([6, 49.5, 6.3, 49.7])]) as any;

/** Two seekers and two hiders; Ann starts with two drafts. */
async function game() {
    const ann = await newPhone();
    ann.polyGeoJSON.set(box());
    ann.add(1);
    ann.add(2);
    ann.startRoomLoop();
    const { id, key } = await ann.startRoom("Ann");
    const join = async (name: string, role: "seeker" | "hider") => {
        const phone = await newPhone();
        phone.role(role);
        phone.startRoomLoop();
        await phone.joinRoom(id, key, name);
        return phone;
    };
    const bob = await join("Bob", "seeker");
    const hal = await join("Hal", "hider");
    const ida = await join("Ida", "hider");
    return { ann, bob, hal, ida, id, key };
}

const all = async (...phones: Phone[]) => {
    for (const phone of phones) await phone.sync();
};

beforeEach(() => {
    serverTime = 1_000_000;
    rooms = new Map();
    vi.stubGlobal("fetch", () => {
        throw new Error("No network in tests");
    });
    vi.spyOn(Date, "now").mockImplementation(() => serverTime);
    vi.stubGlobal("document", undefined);
});

/** The clock runs, everybody seeks. Hal's phone does what a hider's does. */
async function playing({ oldHider = false } = {}) {
    const made = await game();
    const { ann, bob, hal, ida } = made;
    // Only now: the imports above must not find half a page
    vi.stubGlobal("document", {
        visibilityState: "visible",
        addEventListener: () => {},
        removeEventListener: () => {},
    });
    ann.clock.startHiding({ minutes: 1, team: "Hal" });
    ann.clock.startSeekingNow();
    await all(ann, bob, hal, ida);
    for (const phone of oldHider ? [ann, bob] : [ann, bob, hal]) {
        phone.ledger.startLedger();
    }
    await all(ann, bob, hal, ida, ann);
    serverTime += 20_000;
    await all(ann, bob, hal, ida);
    return made;
}

const MINUTES = 5 * 60_000;

describe("startOf", () => {
    it("starts when it arrived, but not before the bar is done", async () => {
        const { startOf } = await import("@/lib/share/handshake");
        const sent = { key: 1, of: 1000, at: 1100 };
        const got = (at: number) => ({ key: 1, of: 1000, at });
        expect(startOf(1000, undefined, got(9000))).toBe(1000);
        expect(startOf(1000, sent, got(1400))).toBe(2700);
        expect(startOf(1000, sent, got(3500))).toBe(3500);
        expect(startOf(1000, sent, got(99_000))).toBe(4600);
        expect(startOf(1000, sent, undefined)).toBe(4600);
        expect(startOf(1000, { ...sent, wait: 0 }, undefined)).toBe(2700);
        expect(startOf(1000, sent, undefined, true)).toBe(Infinity);
        // Asked again since then
        expect(startOf(5000, sent, got(1400))).toBe(5000);
    });
});

describe("the handshake", () => {
    it("starts the time at the same moment on all phones", async () => {
        const { ann, bob, hal, ida } = await playing();
        expect(ann.ledger.ask({ key: 1 })).toBe("asked");
        const { at } = ann.ask(1);
        expect(ann.ask(1).start).toBe(Infinity);
        expect(Object.keys(ann.sendings.get())).toEqual(["ask-1"]);
        await all(ann, hal, hal);
        expect(hal.mark("q:got-ask-1")).toMatchObject({ key: 1, of: at });
        await all(ann, bob, ida);
        for (const phone of [ann, bob, hal, ida]) {
            expect(phone.ask(1)).toMatchObject({ at, start: at + 1700 });
        }
        expect(ann.sending.arrivalOf("ask", 1)).toBe("received");
        serverTime = at + 1600;
        expect(ann.sending.endSendings()).toBe(true);
        serverTime = at + 1700;
        expect(ann.sending.endSendings()).toBe(false);
        // The whole 30 seconds from there
        expect(ann.undoLeft(1)).toBe(30_000);
        serverTime += 29_000;
        expect(ann.undoLeft(1)).toBe(1000);
    });

    it("waits no longer than the cap for a phone which sleeps", async () => {
        const { ann, bob, hal } = await playing();
        ann.ledger.ask({ key: 1 });
        await ann.sync();
        const { at } = ann.mark("q:sent-ask-1");
        expect(ann.sending.arrivalOf("ask", 1)).toBe("waiting");
        serverTime = at + 3400;
        expect(ann.sending.endSendings()).toBe(true);
        serverTime = at + 3500;
        expect(ann.sending.endSendings()).toBe(false);
        serverTime += 60_000;
        await all(hal, hal, ann, bob);
        expect(ann.sending.arrivalOf("ask", 1)).toBe("received");
        for (const phone of [ann, bob, hal]) {
            expect(phone.ask(1).start).toBe(at + 3500);
        }
    });

    it("gives the full time to what went out late", async () => {
        const { ann, bob, hal } = await playing();
        const { deadlineOf } = await import("@/lib/game/model");
        ann.net.online = false;
        ann.ledger.ask({ key: 1 });
        const { at } = ann.ask(1);
        await ann.sync();
        serverTime = at + 3900;
        expect(ann.sending.endSendings()).toBe(true);
        serverTime = at + 4000;
        expect(ann.sending.endSendings()).toBe(false);
        serverTime += 20 * 60_000;
        // Neither late nor too late to take back
        const clock = () => ann.ledger.gameClock.get();
        expect(deadlineOf(ann.ask(1), clock())).toBe(Infinity);
        expect(ann.undoLeft(1)).toBe(30_000);

        ann.net.online = true;
        await all(ann, hal, hal, ann, bob);
        const start = ann.ask(1).start!;
        expect(start).toBeGreaterThan(at + 20 * 60_000);
        for (const phone of [ann, bob, hal]) {
            expect(phone.ask(1)).toMatchObject({ at, start });
        }
        expect(deadlineOf(hal.ask(1), hal.ledger.gameClock.get())).toBe(
            start + MINUTES,
        );
        expect(hal.seen).toEqual([{ type: "submitted", key: 1 }]);
    });

    it("keeps the first time when the server's answer got lost", async () => {
        const { ann, hal } = await playing();
        ann.ledger.ask({ key: 1 });
        ann.net.deaf = true;
        await ann.sync();
        ann.net.deaf = false;
        await all(hal, hal);
        const { start } = hal.ask(1);
        serverTime += 10_000;
        await all(ann, ann, hal);
        expect(ann.ask(1).start).toBe(start);
        expect(hal.ask(1).start).toBe(start);
    });

    it("counts as before with older versions on either side", async () => {
        const { ann, hal } = await playing({ oldHider: true });
        ann.ledger.ask({ key: 1 });
        const { at } = ann.ask(1);
        await all(ann, hal);
        expect(hal.mark("q:got-ask-1")).toBeUndefined();
        serverTime += 20_000;
        await all(hal, ann);
        // Awake, but it does not know how to say so
        expect(ann.sending.arrivalOf("ask", 1)).toBeNull();
        expect(ann.ask(1).start).toBeLessThanOrEqual(at + 3700);

        // An older seeker sends without a mark
        const next = await playing();
        next.ann.updateQuestionData(1, { submittedAt: serverTime });
        await all(next.ann, next.hal, next.hal, next.ann);
        expect(next.hal.ask(1).start).toBeUndefined();
        expect(next.hal.mark("q:got-ask-1")).toBeUndefined();
    });

    it("begins anew after an undo", async () => {
        const { ann, hal } = await playing();
        ann.ledger.ask({ key: 1 });
        await all(ann, hal, hal, ann);
        expect(ann.undo.undoAsk(1)).toBe(true);
        expect(ann.sending.endSendings()).toBe(false);
        await all(ann, hal);
        expect(hal.keys()).toEqual([]);
        serverTime += 10_000;
        expect(ann.ledger.ask({ key: 1 })).toBe("asked");
        const { at } = ann.ask(1);
        await all(ann, hal, hal, ann);
        expect(ann.mark("q:got-ask-1").of).toBe(at);
        for (const phone of [ann, hal]) {
            expect(phone.ask(1).start).toBe(at + 1700);
        }
    });

    it("works the same for a photo question", async () => {
        const { ann, hal } = await playing();
        ann.ledger.askPhoto("photo:tree", "Tree");
        const { key, at } = ann.ledger.asks.get()[0];
        await all(ann, hal, hal, ann);
        for (const phone of [ann, hal]) {
            expect(phone.ask(key).start).toBe(at + 1700);
        }
    });

    it("tells the hiders that their answer arrived", async () => {
        const { ann, hal } = await playing();
        ann.ledger.ask({ key: 1 });
        await all(ann, hal, hal, ann);
        serverTime += 60_000;
        hal.ledger.reply(1, "answered", { patch: { within: true } });
        const { at } = hal.ledger.replyOf(1)!;
        expect(Object.keys(hal.sendings.get())).toEqual(["reply-1"]);
        expect(hal.ledger.replyStart(hal.ledger.replyOf(1)!)).toBe(Infinity);
        await all(hal, ann, ann, hal);
        expect(hal.sending.arrivalOf("reply", 1)).toBe("received");
        expect(hal.ledger.replyStart(hal.ledger.replyOf(1)!)).toBe(at + 1700);
        serverTime = at + 1700;
        expect(hal.undo.replyUndoLeft(1)).toBe(30_000);
        // Whether it was late still goes by the tap
        expect(ann.ledger.replyOf(1)!.at).toBe(at);
    });

    it("puts one of two questions asked at once back in line", async () => {
        const { ann, bob, hal } = await playing();
        ann.ledger.ask({ key: 1 });
        serverTime += 10;
        bob.ledger.ask({ key: 2 });
        for (let i = 0; i < 4; i++) await all(ann, bob, hal);
        expect(hal.keys()).toEqual([1]);
        expect(bob.ledger.queue.get()?.key).toBe(2);
        expect(hal.mark("q:got-ask-2")).toBeUndefined();
    });

    it("needs no room", async () => {
        const hal = await newPhone();
        hal.role("hider");
        hal.add(1);
        hal.ledger.reply(1, "answered", { patch: { within: true } });
        expect(hal.sendings.get()).toEqual({});
        expect(hal.mark("q:sent-reply-1")).toBeUndefined();
    });
});
