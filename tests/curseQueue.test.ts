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
    const asking = await import("@/lib/game/requests");
    const undo = await import("@/lib/game/undo");
    const proof = await import("@/lib/game/proof");
    const rules = await import("@/lib/game/clock");
    const travel = await import("@/components/cards/travel");
    const curses = await import("@/lib/game/curses");
    const traps = await import("@/lib/game/traps");
    const { questionSchema } = await import("@/maps/schema");

    const net = { online: true };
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
                return serve(id, request);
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
        roundNews: events.roundNews,
        curses,
        traps,
        clock: rules,
        ledger,
        asking,
        undo,
        proof,
        travel,
        changeHouseRules: rules.changeHouseRules,
        setAnswerTimes: rules.setAnswerTimes,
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
        sync: async () => {
            serverTime += 6000;
            await session.syncNow();
        },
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
});

const MINUTE = 60_000;

const draft = {
    card: "right-turn",
    name: "Right Turn",
    task: "Turn only right",
    minutes: 20,
    blocks: false,
};
const block = { name: "Freeze", task: "", minutes: 10, blocks: true };

const curseKeys = (phone: Phone) =>
    Object.keys(phone.ledger.records.get()).filter((k) =>
        k.startsWith("q:curse-"),
    );

/** A game with every phone's ledger running, seeking already. */
async function running() {
    const made = await game();
    const { ann, bob, hal, ida } = made;
    const phones = [ann, bob, hal, ida];
    expect(ann.clock.startHiding({ minutes: 1, team: "Hal" })).toBe(true);
    ann.clock.startSeekingNow();
    await all(...phones);
    // Only now: the imports above must not find half a page
    vi.stubGlobal("document", {
        visibilityState: "visible",
        addEventListener: () => {},
        removeEventListener: () => {},
    });
    const stops = phones.map((p) => p.ledger.startLedger());
    /** Until everyone has everything, and has done what was due. */
    const spread = async () => {
        for (let i = 0; i < 3; i++) await all(...phones);
    };
    await spread();
    const stop = () => {
        stops.forEach((s) => s());
        vi.unstubAllGlobals();
    };
    return { ...made, spread, stop };
}

beforeEach(() => {
    // The ledger tells "heard lately" by the same time as the room
    vi.spyOn(Date, "now").mockImplementation(() => serverTime);
});

describe("a curse after the answer", () => {
    it("is played once, at the reveal, before the waiting question", async () => {
        const { ann, bob, hal, spread, stop } = await running();
        expect(ann.ledger.ask({ key: 1 })).toBe("asked");
        await spread();
        expect(hal.curses.openQuestion()?.key).toBe(1);
        const id = hal.curses.playAfter(block, 1);
        await spread();
        expect(ann.ledger.ask({ key: 2 })).toBe("queued");
        await spread();
        expect(curseKeys(bob)).toEqual([]);

        hal.ledger.reply(1, "answered", { patch: { within: true } });
        const revealed = hal.ledger.replyOf(1)!.revealAt;
        await spread();
        for (const phone of [ann, bob, hal]) {
            expect(curseKeys(phone)).toEqual([`q:curse-${id}`]);
            expect(phone.ledger.curses.get()[0]).toMatchObject({
                at: revealed,
                until: revealed + 10 * MINUTE,
                blocks: true,
            });
            expect(phone.ledger.curseNext.get()).toBeNull();
        }
        // The curse came first, so the question still waits
        expect(ann.data(2).submittedAt).toBeUndefined();
        expect(ann.ledger.queue.get()?.key).toBe(2);
        stop();
    });

    it("waits for a held answer, and a veto plays it too", async () => {
        const { ann, hal, spread, stop } = await running();
        ann.ledger.ask({ key: 1 });
        await spread();
        hal.ledger.reply(1, "veto", { atDeadline: true });
        hal.curses.playAfter(draft, 1);
        await spread();
        expect(curseKeys(ann)).toEqual([]);
        serverTime += 6 * MINUTE;
        await spread();
        expect(curseKeys(ann)).toHaveLength(1);
        stop();
    });

    it("is played by an answer the seekers entered", async () => {
        const { ann, hal, spread, stop } = await running();
        ann.ledger.ask({ key: 1 });
        await spread();
        hal.curses.playAfter(draft, 1);
        await spread();
        ann.ledger.enterReply(1, { within: true }, "Within");
        await spread();
        expect(curseKeys(hal)).toHaveLength(1);
        stop();
    });

    it("stays with the hiders when the question is taken back", async () => {
        const { ann, hal, spread, stop } = await running();
        ann.ledger.ask({ key: 1 });
        await spread();
        hal.curses.playAfter(draft, 1);
        await spread();
        expect(ann.takeBackQuestion(1)).toBe(true);
        await spread();
        expect(curseKeys(hal)).toEqual([]);
        expect(hal.ledger.curseNext.get()?.after).toBe(1);
        hal.curses.playNow(hal.ledger.curseNext.get()!);
        await spread();
        expect(curseKeys(ann)).toHaveLength(1);
        expect(ann.ledger.curseNext.get()).toBeNull();
        stop();
    });
});

describe("the minute between queued questions", () => {
    it("holds the next one if the answered one was queued", async () => {
        const { ann, bob, hal, spread, stop } = await running();
        ann.add(3);
        await spread();
        ann.ledger.ask({ key: 1 });
        await spread();
        expect(ann.ledger.ask({ key: 2 })).toBe("queued");
        await spread();

        // Question 1 was asked by hand: no wait
        hal.ledger.reply(1, "answered", { patch: { within: true } });
        await spread();
        expect(bob.data(2).submittedAt).toBeDefined();

        ann.ledger.ask({ key: 3 });
        await spread();
        hal.ledger.reply(2, "answered", { patch: { within: true } });
        // Well within the minute
        await all(hal, ann, hal);
        expect(bob.data(2).submittedAt).toBeDefined();
        expect(ann.data(3).submittedAt).toBeUndefined();
        const until = ann.ledger.queueWaitsUntil()!;
        expect(until).toBe(hal.ledger.replyOf(2)!.revealAt + MINUTE);
        // By hand it waits in the same place
        expect(ann.ledger.ask({ key: 3 })).toBe("queued");

        serverTime = until;
        await spread();
        expect(ann.data(3).submittedAt).toBeGreaterThanOrEqual(until);
        stop();
    });

    it("does not wait if the house rules say so", async () => {
        const { ann, hal, spread, stop } = await running();
        ann.changeHouseRules({ queueGap: false });
        ann.ledger.ask({ key: 1 });
        await spread();
        ann.ledger.ask({ key: 2 });
        await spread();
        hal.ledger.reply(1, "answered", { patch: { within: true } });
        await spread();
        ann.add(3);
        ann.ledger.ask({ key: 3 });
        hal.ledger.reply(2, "answered", { patch: { within: true } });
        await all(hal, ann, hal, ann);
        expect(ann.data(3).submittedAt).toBeDefined();
        stop();
    });

    it("lets a question be asked by hand when none waits", async () => {
        const { ann, hal, spread, stop } = await running();
        ann.add(3);
        await spread();
        ann.ledger.ask({ key: 1 });
        ann.ledger.ask({ key: 2 });
        await spread();
        hal.ledger.reply(1, "answered", { patch: { within: true } });
        await spread();
        hal.ledger.reply(2, "answered", { patch: { within: true } });
        await spread();
        expect(ann.ledger.ask({ key: 3 })).toBe("asked");
        stop();
    });
});

describe("a time trap", () => {
    const station = { id: "n1", name: "Gare", lat: 49.6, lng: 6.13 };

    it("counts once, also when two seekers report it", async () => {
        const { ann, bob, hal, spread, stop } = await running();
        const id = hal.traps.layTrap(station);
        await spread();
        serverTime += 61 * MINUTE;
        await spread();
        ann.traps.springTrap(id);
        bob.traps.springTrap(id);
        await spread();
        const penalties = hal.ledger.penalties.get();
        expect(penalties.map((p) => p.id)).toEqual([`trap-${id}`]);
        expect(penalties[0].minutes).toBeLessThan(0);
        hal.traps.undoTrap(id);
        await spread();
        expect(ann.ledger.penalties.get()).toEqual([]);
        expect(ann.traps.traps.get()[0].sprungAt).toBeUndefined();
        stop();
    });

    it("is noticed from a fresh location of a seeker", async () => {
        const { traps } = await newPhone();
        const list = [
            {
                id: "a",
                station,
                at: 0,
                minutes: 0,
                growMinutes: 4,
                growEvery: 15,
            },
        ];
        const near = (lat: number, at: number) =>
            traps.trapsNear(
                list,
                [
                    {
                        clientId: "x",
                        name: "Ann",
                        role: "seeker",
                        seenAt: at,
                        isMe: false,
                        location: { lat, lng: 6.13, accuracy: 10, at },
                    },
                ],
                10 * MINUTE,
            ).length;
        expect(near(49.601, 10 * MINUTE)).toBe(1);
        expect(near(49.603, 10 * MINUTE)).toBe(0);
        expect(near(49.6, 5 * MINUTE)).toBe(0);
    });
});
