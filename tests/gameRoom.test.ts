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
        ledger,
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

describe("presence", () => {
    it("never places a hider", async () => {
        const { buildPresence } = await newPhone();
        const fix = { lat: 49.123456789, lng: 6.1, accuracy: 7.4, at: 10 };
        expect(buildPresence("Hal", true, true, fix, 0)).toEqual({
            name: "Hal",
            role: "hider",
        });
        expect(buildPresence("A".repeat(60), false, true, fix, 5)).toEqual({
            name: "A".repeat(40),
            role: "seeker",
            location: { lat: 49.12346, lng: 6.1, accuracy: 7, at: 15 },
        });
        expect(buildPresence("Ann", false, false, fix, 0).location).toBe(
            undefined,
        );
    });

    it("reads old and broken ones", async () => {
        const { parsePresence } = await newPhone();
        expect(parsePresence("Old")).toEqual({ name: "Old", role: "seeker" });
        for (const bad of [null, 5, {}, { name: 1, role: "seeker" }]) {
            expect(parsePresence(bad).name).toBe("");
        }
    });
});

describe("game room", () => {
    it("keeps drafts from hiders without deleting them", async () => {
        const { ann, bob, hal, ida, id } = await game();
        const rev = rooms.get(id)!.rev;
        await all(hal, ida, bob, ann, hal);
        expect(hal.keys()).toEqual([]);
        expect(ida.keys()).toEqual([]);
        expect(bob.keys()).toEqual([1, 2]);
        expect(rooms.get(id)!.rev).toBe(rev);
        expect(hal.players.get().map((p) => [p.name, p.role])).toEqual([
            ["Ann", "seeker"],
            ["Bob", "seeker"],
            ["Hal", "hider"],
            ["Ida", "hider"],
        ]);

        // Also after a reload
        const again = await newPhone(hal.disk);
        again.startRoomLoop();
        await again.sync();
        expect(again.keys()).toEqual([]);
        expect(rooms.get(id)!.rev).toBe(rev);
    });

    it("goes from draft to submitted to answered", async () => {
        const { ann, bob, hal, ida } = await game();
        expect(ann.submitQuestion(1)).toBe(true);
        expect(ann.data(1).drag).toBe(false);
        await all(ann, bob, hal, ida);
        expect(hal.keys()).toEqual([1]);
        expect(hal.data(1).drag).toBe(false);
        expect(hal.seen).toEqual([{ type: "submitted", key: 1 }]);
        expect(ida.seen).toEqual([{ type: "submitted", key: 1 }]);
        expect(bob.seen).toEqual([]);
        expect(ann.seen).toEqual([]);

        hal.updateQuestionData(1, { within: false, answered: true });
        await all(hal, ann, bob, ida);
        for (const phone of [ann, bob, ida]) {
            expect(phone.data(1)).toMatchObject({
                answered: true,
                within: false,
            });
        }
        expect(ann.seen).toEqual([{ type: "answered", key: 1 }]);
        expect(bob.seen).toEqual([{ type: "answered", key: 1 }]);
        expect(hal.seen).toHaveLength(1);
        expect(ann.takeBackQuestion(1)).toBe(false);
    });

    it("takes a question back, also offline", async () => {
        const { ann, hal } = await game();
        ann.net.online = false;
        expect(ann.submitQuestion(2)).toBe(true);
        await ann.sync();
        ann.net.online = true;
        await all(ann, hal);
        expect(hal.keys()).toEqual([2]);

        expect(ann.takeBackQuestion(2)).toBe(true);
        expect(ann.data(2)).toMatchObject({ drag: true });
        await all(ann, hal);
        expect(hal.keys()).toEqual([]);
        expect(ann.keys()).toEqual([1, 2]);
    });

    it("lets hiders answer and nothing else", async () => {
        const { ann, hal, id } = await game();
        ann.submitQuestion(1);
        await all(ann, hal);
        const rev = rooms.get(id)!.rev;

        hal.updateQuestionData(1, { radius: 9 });
        expect(hal.data(1).radius).toBe(3);
        hal.questions.set([]);
        expect(hal.keys()).toEqual([1]);
        hal.add(7);
        expect(hal.keys()).toEqual([1]);
        await all(hal, ann);
        expect(rooms.get(id)!.rev).toBe(rev);
        expect(ann.keys()).toEqual([1, 2]);
    });

    it("switches roles without sending changes", async () => {
        const { ann, bob, id } = await game();
        ann.submitQuestion(1);
        await all(ann, bob);
        const rev = rooms.get(id)!.rev;
        bob.role("hider");
        expect(bob.keys()).toEqual([1]);
        await all(bob, ann);
        bob.role("seeker");
        expect(bob.keys().sort()).toEqual([1, 2]);
        await all(bob, ann);
        expect(rooms.get(id)!.rev).toBe(rev);
        expect(ann.keys()).toEqual([1, 2]);
        expect(bob.seen).toEqual([]);
    });

    it("lets a hider start a room, keeping the drafts in it", async () => {
        const hal = await newPhone();
        hal.polyGeoJSON.set(box());
        hal.role("hider");
        hal.add(5);
        hal.startRoomLoop();
        const { id } = await hal.startRoom("Hal");
        expect(hal.keys()).toEqual([]);
        await hal.sync();
        expect(rooms.get(id)!.stored.get("q:5")!.blob).not.toBeNull();
    });

    it("keeps an answer when a seeker changed something else", async () => {
        const { ann, hal } = await game();
        ann.submitQuestion(1);
        await all(ann, hal);

        hal.net.online = false;
        serverTime += 1000;
        hal.updateQuestionData(1, { within: false, answered: true });
        serverTime += 1000;
        ann.updateQuestionData(1, { color: "black" });
        await ann.sync();
        hal.net.online = true;
        await all(hal, hal, ann);
        for (const phone of [ann, hal]) {
            expect(phone.data(1)).toMatchObject({
                answered: true,
                within: false,
                color: "black",
            });
        }
    });

    it("does not answer a question taken back later", async () => {
        const { ann, hal } = await game();
        ann.submitQuestion(1);
        await all(ann, hal);
        hal.net.online = false;
        serverTime += 1000;
        hal.updateQuestionData(1, { answered: true });
        serverTime += 1000;
        ann.takeBackQuestion(1);
        await ann.sync();
        hal.net.online = true;
        await all(hal, ann);
        expect(hal.keys()).toEqual([]);
        expect(ann.data(1).answered).toBe(false);
        expect(ann.seen).toEqual([]);
    });
});

describe("disregarded stations", () => {
    it("are shared among seekers and kept from hiders", async () => {
        const { ann, bob, hal } = await game();
        ann.disregardedStations.set(["node/2", "node/1"]);
        await all(ann, bob, hal);
        expect(bob.disregardedStations.get()).toEqual(["node/1", "node/2"]);
        expect(hal.disregardedStations.get()).toEqual([]);

        // A hider neither changes nor deletes them
        hal.disregardedStations.set(["node/3"]);
        expect(hal.disregardedStations.get()).toEqual([]);
        await all(hal, ann);
        expect(ann.disregardedStations.get()).toHaveLength(2);

        bob.disregardedStations.set(["node/2"]);
        await all(bob, ann);
        expect(ann.disregardedStations.get()).toEqual(["node/2"]);
        ann.disregardedStations.set([]);
        await all(ann, bob);
        expect(bob.disregardedStations.get()).toEqual([]);
    });

    it("come with joining as a seeker, replacing the own ones", async () => {
        const { ann, id, key } = await game();
        ann.disregardedStations.set(["node/1"]);
        await ann.sync();
        for (const [role, expected] of [
            ["seeker", ["node/1"]],
            ["hider", []],
        ] as const) {
            const phone = await newPhone();
            phone.disregardedStations.set(["node/9"]);
            phone.role(role);
            phone.startRoomLoop();
            await phone.joinRoom(id, key, "Late");
            expect(phone.disregardedStations.get()).toEqual(expected);
        }
        await ann.sync();
        expect(ann.disregardedStations.get()).toEqual(["node/1"]);
    });
});

describe("prepared area", () => {
    it("reaches everyone, whoever publishes it, and stays", async () => {
        const { ann, bob, hal } = await game();
        const value = { key: "area", parts: [{ id: "a", key: "b" }] };
        hal.publishPrepared(value);
        await all(hal, ann, bob);
        expect(ann.sharedPrepared()).toEqual(value);
        ann.updateQuestionData(1, { radius: 5 });
        await all(ann, bob, hal);
        for (const phone of [ann, bob, hal]) {
            expect(phone.sharedPrepared()).toEqual(value);
        }
        expect(ann.keys()).toEqual([1, 2]);
    });
});

describe("the seekers' endgame station", () => {
    const record = (phone: Phone) =>
        phone.room.get()!.state.records["q:endgame"]?.value ?? null;

    it("is shared, ended, and holds nothing but the choice", async () => {
        const { ann, hal, id, key } = await game();
        const cal = await newPhone();
        const search = await import("@/lib/searchStation");
        cal.startRoomLoop();
        await cal.joinRoom(id, key, "Cal");

        search.startSearch("node/1");
        await all(cal, ann);
        expect(record(ann)).toEqual({
            id: "node/1",
            stopId: null,
            by: "Cal",
            at: expect.any(Number),
        });
        search.endSearch();
        await all(cal, ann);
        expect(record(ann)).toBeNull();
        expect(search.stationSearch.get()).toBeNull();
        expect(hal.keys()).toEqual([]);
    });

    it("ignores a shared map of an older version", async () => {
        const { ann, bob, hal } = await game();
        ann.publishRecords({
            "q:zone-hider": { station: { id: "node/1", name: "H" } },
        });
        await all(ann, bob, hal);
        expect(bob.keys()).toEqual([1, 2]);
        expect(hal.keys()).toEqual([]);
    });
});

describe("a new round", () => {
    it("clears the round for everyone, whoever starts it", async () => {
        const { ann, bob, hal } = await game();
        ann.submitQuestion(1);
        ann.disregardedStations.set(["node/9"]);
        ann.publishPrepared({ parts: ["abc"] });
        await all(ann, bob, hal);
        expect(hal.keys()).toEqual([1]);
        const spot = { lat: 49.6, lng: 6.1, updatedAt: 1 };
        hal.hider.set({ ...hal.hider.get(), spot });
        ann.publishRecords({ "q:endgame": { id: "node/1" } });
        await all(ann, hal);

        // The hider can't see draft 2, which goes as well
        hal.startNewRound();
        expect(hal.hider.get()).toMatchObject({ enabled: true, spot: null });
        await all(hal, ann, bob);
        for (const phone of [ann, bob, hal]) {
            expect(phone.keys()).toEqual([]);
            expect(phone.disregardedStations.get()).toEqual([]);
            expect(
                phone.room.get()!.state.records["q:endgame"]?.value ?? null,
            ).toBeNull();
            expect(phone.sharedPrepared()).toEqual({ parts: ["abc"] });
        }
        expect(ann.roundNews.get()).toEqual({ by: "Hal" });
        expect(hal.roundNews.get()).toBeNull();

        // Told once, and the next round works as usual
        ann.roundNews.set(null);
        ann.add(3);
        ann.submitQuestion(3);
        await all(ann, bob, hal, ann);
        expect(hal.keys()).toEqual([3]);
        expect(ann.roundNews.get()).toBeNull();
    });

    it("clears other hiders and drops answers to old questions", async () => {
        const { ann, hal, ida } = await game();
        ann.submitQuestion(1);
        await all(ann, hal, ida);
        const spot = { lat: 49.6, lng: 6.1, updatedAt: 1 };
        ida.hider.set({ ...ida.hider.get(), spot });
        ida.net.online = false;
        ida.updateQuestionData(1, { answered: true, within: true });
        serverTime += 1000;
        ann.startNewRound();
        await ann.sync();
        ida.net.online = true;
        await all(ida, ann);
        expect(ida.keys()).toEqual([]);
        expect(ann.keys()).toEqual([]);
        expect(ida.hider.get().spot).toBeNull();
    });

    it("is not news to someone who joins later", async () => {
        const { ann, id, key } = await game();
        ann.startNewRound();
        await ann.sync();
        const eve = await newPhone();
        eve.startRoomLoop();
        await eve.joinRoom(id, key, "Eve");
        await eve.sync();
        expect(eve.roundNews.get()).toBeNull();
    });
});

describe("seeker locations", () => {
    it("are followed every 3 s by hiders and every 5 s by seekers", async () => {
        const { ann, bob, hal } = await game();
        const next = (phone: Phone) =>
            Math.min(...[...phone.timers.values()].map((t) => t.ms));
        serverTime += 10 * 60_000;
        await all(ann, bob, hal);
        expect(next(hal)).toBe(10_000);
        ann.fix(49.6);
        await all(ann, bob, hal);
        expect(next(hal)).toBe(3000);
        expect(next(bob)).toBe(5000);
        serverTime += 6 * 60_000;
        await all(hal);
        expect(next(hal)).toBe(10_000);
    });

    const annAt = (phone: Phone) =>
        phone.players.get().find((p) => p.name === "Ann")?.location;

    it("are shared by seekers only, and dropped at once", async () => {
        const { ann, bob, hal } = await game();
        expect(hal.gps.watching).toBeNull();
        expect(ann.locationState.get().state).toBe("waiting");
        ann.fix(49.6);
        expect(ann.locationState.get().state).toBe("sharing");
        await all(ann, bob, hal);
        expect(annAt(bob)).toMatchObject({ lat: 49.6, lng: 6.1 });
        expect(annAt(hal)).toMatchObject({ lat: 49.6 });
        expect(
            hal.players.get().filter((p) => p.role === "hider" && p.location),
        ).toEqual([]);

        // A poor fix doesn't replace a good one.
        ann.fix(50, 6.1, 5000);
        expect(ann.currentFix()!.lat).toBe(49.6);

        // Moving far asks for a sync, but not within 5 s of the last one.
        await ann.sync();
        ann.fix(49.61);
        expect([...ann.timers.values()].map((t) => t.ms)).toContain(5000);

        ann.role("hider");
        expect(ann.gps.watching).toBeNull();
        expect(ann.currentFix()).toBeNull();
        expect(ann.locationState.get()).toEqual({ state: "off" });
        await all(ann, bob);
        expect(annAt(bob)).toBeUndefined();

        ann.role("seeker");
        ann.fix(49.6);
        ann.shareLocation.set(false);
        expect(ann.gps.watching).toBeNull();
        await all(ann, bob);
        expect(annAt(bob)).toBeUndefined();
    });

    it("are taken back when leaving", async () => {
        const { ann, bob } = await game();
        ann.fix(49.6);
        await all(ann, bob);
        ann.leaveRoom();
        expect(ann.gps.watching).toBeNull();
        expect(ann.players.get()).toEqual([]);
        serverTime += 6000;
        [...ann.timers.values()].forEach((t) => t.run());
        await new Promise((resolve) => setTimeout(resolve, 50));
        await bob.sync();
        expect(annAt(bob)).toBeUndefined();
    });
});

describe("the game records", () => {
    const listeners: (() => void)[] = [];
    const wake = () => listeners.forEach((run) => run());
    beforeEach(() => {
        listeners.length = 0;
        vi.spyOn(Date, "now").mockImplementation(() => serverTime);
        vi.stubGlobal("document", {
            visibilityState: "visible",
            addEventListener: (_: string, run: () => void) =>
                listeners.push(run),
            removeEventListener: () => {},
        });
    });

    it("shows an answer held back until the deadline on time", async () => {
        const { ann, hal } = await game();
        ann.ledger.startLedger();
        ann.submitQuestion(1);
        await all(ann, hal);
        hal.ledger.reply(1, "answered", {
            atDeadline: true,
            patch: { within: false },
        });
        await all(hal, ann);
        expect(ann.data(1).answered).toBe(false);
        expect(ann.ledger.blockedNow()).toMatchObject({ why: "waiting" });
        serverTime += 5 * 60_000;
        await all(ann);
        expect(ann.data(1)).toMatchObject({ answered: true, within: false });
    });

    it("does not use an old answer when a question is asked again", async () => {
        const { ann, hal } = await game();
        ann.ledger.startLedger();
        ann.submitQuestion(1);
        await all(ann, hal);
        hal.ledger.reply(1, "answered", {
            atDeadline: true,
            patch: { within: false },
        });
        await all(hal, ann);
        ann.takeBackQuestion(1);
        serverTime += 6 * 60_000;
        await all(ann);
        ann.submitQuestion(1);
        await all(ann, ann);
        expect(ann.data(1).answered).toBe(false);
        expect(ann.ledger.blockedNow()).toMatchObject({ why: "waiting" });
    });

    it("asks a waiting question once, also when a phone wakes up late", async () => {
        const { ann, bob, hal } = await game();
        await all(ann, bob);
        ann.ledger.startLedger();
        ann.ledger.writeRecords({
            "q:hold": { from: 0, until: null, label: "Curse" },
        });
        expect(ann.ledger.ask({ key: 1 })).toBe("queued");
        await all(ann, bob, hal);
        bob.ledger.startLedger();
        // Bob's phone sleeps while the question is asked and answered
        hal.ledger.writeRecords({ "q:hold": null });
        await all(hal, ann, ann);
        expect(ann.stageOf(ann.questions.get()[0])).toBe("submitted");
        await all(hal);
        hal.updateQuestionData(1, { answered: true, within: false });
        await all(hal);
        serverTime += 60_000;
        wake();
        expect(bob.stageOf(bob.questions.get()[0])).toBe("draft");
        await all(bob, ann);
        expect(ann.data(1)).toMatchObject({ answered: true, within: false });
        expect(bob.data(1)).toMatchObject({ answered: true, within: false });
    });

    it("keeps the time of an answer that is corrected later", async () => {
        const { ann, hal } = await game();
        ann.submitQuestion(1);
        await all(ann, hal);
        hal.ledger.reply(1, "answered", {});
        const { at } = hal.ledger.replyOf(1)!;
        serverTime += 20 * 60_000;
        hal.ledger.amendReply(1, { label: "Outside" });
        expect(hal.ledger.replyOf(1)).toMatchObject({ at, label: "Outside" });
    });

    it("takes the clock along into a new room", async () => {
        const ann = await newPhone();
        ann.ledger.startLedger();
        ann.ledger.writeRecords({ "q:game": { hidingFrom: 5, pauses: [] } });
        await ann.startRoom("Ann");
        expect(ann.ledger.gameClock.get()).toMatchObject({ hidingFrom: 5 });
    });
});
