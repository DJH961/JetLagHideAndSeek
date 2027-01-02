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
    const clearing = await import("@/lib/game/clearing");
    const undo = await import("@/lib/game/undo");
    const proof = await import("@/lib/game/proof");
    const rules = await import("@/lib/game/clock");
    const travel = await import("@/components/cards/travel");
    const { questionSchema } = await import("@/maps/schema");
    const manual = await import("@/lib/share/manualAnswers");
    const alone = await import("@/lib/share/continueAlone");
    const numbering = await import("@/lib/numbering");
    const control = await import("@/lib/hiderController");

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
        manual,
        ...alone,
        numbering,
        control,
        asking,
        clearing,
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

describe("presence", () => {
    it("never places a hider", async () => {
        const { buildPresence } = await newPhone();
        const fix = { lat: 49.123456789, lng: 6.1, accuracy: 7.4, at: 10 };
        expect(buildPresence("Hal", true, true, fix, 0)).toEqual({
            name: "Hal",
            role: "hider",
            app: expect.any(Number),
        });
        expect(buildPresence("A".repeat(60), false, true, fix, 5)).toEqual({
            name: "A".repeat(40),
            role: "seeker",
            app: expect.any(Number),
            location: { lat: 49.12346, lng: 6.1, accuracy: 7, at: 15 },
        });
        expect(buildPresence("Ann", false, false, fix, 0).location).toBe(
            undefined,
        );
    });

    it("reads old and broken ones", async () => {
        const { parsePresence } = await newPhone();
        expect(parsePresence("Old")).toEqual({
            name: "Old",
            role: "seeker",
            app: 0,
        });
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
    }, 30_000);

    it("goes on after a reload, without asking to join", async () => {
        const { id, key } = await game();
        const cal = await newPhone();
        let search = await import("@/lib/searchStation");
        cal.startRoomLoop();
        await cal.joinRoom(id, key, "Cal");
        search.startSearch("node/1");
        await all(cal);

        const again = await newPhone(cal.disk);
        search = await import("@/lib/searchStation");
        expect(search.stationSearch.get()).toBeNull();
        search.resumeSearch();
        expect(search.stationSearch.get()).toMatchObject({
            stationId: "node/1",
            hider: false,
        });
        search.endSearch();
        await all(again);
        await newPhone(cal.disk);
        search = await import("@/lib/searchStation");
        search.resumeSearch();
        expect(search.stationSearch.get()).toBeNull();
    }, 30_000);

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

    it("puts the hider's own answer over one entered while offline", async () => {
        const { ann, bob, hal } = await game();
        ann.ledger.startLedger();
        bob.ledger.startLedger();
        ann.submitQuestion(1);
        await all(ann, bob, hal);
        // As sent at once, without signal
        hal.updateQuestionData(1, { within: false, answered: true });
        hal.ledger.reply(1, "answered", {
            label: "Outside",
            patch: { within: false },
        });
        serverTime += 60_000;
        ann.ledger.enterReply(1, { within: true }, "Inside");
        await all(ann, bob);
        expect(bob.data(1).within).toBe(true);
        for (let i = 0; i < 3; i++) await all(hal, ann, bob);
        for (const phone of [ann, bob, hal]) {
            expect(phone.data(1)).toMatchObject({
                answered: true,
                within: false,
            });
        }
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

    it("asks the waiting question when a sync lifts the curse", async () => {
        const { ann, hal } = await game();
        ann.ledger.startLedger();
        ann.ledger.writeRecords({
            "q:hold": { from: 0, until: null, label: "Curse" },
        });
        ann.ledger.ask({ key: 1 });
        await all(ann, hal);
        await ann.sync();
        hal.ledger.writeRecords({ "q:hold": null });
        // Ann's last sync is recent, so she asks during this one
        await all(hal, ann);
        await all(ann, hal);
        expect(ann.stageOf(ann.questions.get()[0])).toBe("submitted");
        expect(hal.keys()).toEqual([1]);
    });

    it("shows an answer arriving with a sync, and says so once", async () => {
        const { ann, hal } = await game();
        ann.ledger.startLedger();
        ann.submitQuestion(1);
        await all(ann, hal);
        hal.ledger.reply(1, "answered", { patch: { within: false } });
        await all(hal, ann, ann);
        expect(ann.data(1)).toMatchObject({ answered: true, within: false });
        expect(ann.seen).toEqual([{ type: "answered", key: 1 }]);
    });

    it("takes the clock along into a new room", async () => {
        const ann = await newPhone();
        ann.ledger.startLedger();
        ann.ledger.writeRecords({ "q:game": { hidingFrom: 5, pauses: [] } });
        await ann.startRoom("Ann");
        expect(ann.ledger.gameClock.get()).toMatchObject({ hidingFrom: 5 });
    });

    /* Deleting */

    it("deletes an asked question only once both sides agree", async () => {
        const { ann, bob, hal } = await game();
        ann.ledger.startLedger();
        ann.submitQuestion(1);
        await all(ann, bob, hal);
        hal.ledger.reply(1, "veto");
        await all(hal, ann, bob);
        expect(ann.asking.deleteQuestion(2)).toBe("deleted");
        expect(ann.asking.deleteQuestion(1)).toBe("asked");
        await all(ann, hal);
        expect(ann.keys()).toEqual([1]);
        hal.asking.declineRequest("delete-1");
        await all(hal, ann);
        expect(ann.keys()).toEqual([1]);

        ann.asking.deleteQuestion(1);
        await all(ann, hal);
        bob.net.online = false;
        hal.asking.agreeRequest("delete-1");
        await all(hal, ann, ann, hal);
        expect(ann.keys()).toEqual([]);
        expect(hal.keys()).toEqual([]);
        expect(ann.ledger.replyOf(1)).toBeUndefined();

        // Bob was offline and changed it meanwhile
        bob.updateQuestionData(1, { color: "black" });
        bob.net.online = true;
        bob.ledger.startLedger();
        await all(bob, bob, ann, bob, hal);
        for (const phone of [ann, bob, hal]) expect(phone.keys()).toEqual([]);
        expect(ann.ledger.asks.get()).toEqual([]);
    });

    it("takes a question back only once both sides agree", async () => {
        const { ann, hal } = await game();
        ann.ledger.startLedger();
        ann.submitQuestion(1);
        await all(ann, hal);
        ann.asking.askToTakeBack(1);
        await all(ann, hal);
        expect(ann.stageOf(ann.questions.get()[0])).toBe("submitted");
        hal.asking.agreeRequest("back-1");
        await all(hal, ann, ann);
        expect(ann.stageOf(ann.questions.get()[0])).toBe("draft");
        // The old agreement does not count for asking it again
        serverTime += 60_000;
        ann.submitQuestion(1);
        await all(ann, hal, ann);
        expect(ann.stageOf(ann.questions.get()[0])).toBe("submitted");
    });

    it("deletes a photo question a hider proposed to delete", async () => {
        const { ann, hal } = await game();
        ann.ledger.askPhoto("photo:tree", "A tree");
        await all(ann, hal);
        const { key } = hal.ledger.asks.get()[0];
        hal.ledger.reply(key, "answered");
        expect(hal.asking.deleteQuestion(key)).toBe("asked");
        await all(hal, ann);
        ann.asking.agreeRequest(`delete-${key}`);
        await all(ann, hal);
        for (const phone of [ann, hal]) {
            expect(phone.ledger.asks.get()).toEqual([]);
            expect(phone.ledger.replyOf(key)).toBeUndefined();
        }
    });

    it("clears the old area's questions for everybody, once no game runs", async () => {
        const { ann, hal } = await game();
        ann.submitQuestion(1);
        await all(ann, hal);
        expect(hal.keys()).toEqual([1]);
        expect(ann.clearing.lostWithArea.get()).toBe("2 questions");
        const clock = {
            size: "small",
            hidingFrom: Date.now() - 3_600_000,
            hidingMinutes: 30,
            plannedMinutes: 30,
            seekFrom: null,
            foundAt: null as number | null,
            pauses: [],
            team: "",
            hiders: [],
        };
        ann.ledger.writeRecords({ "q:game": clock });
        expect(ann.clearing.lostWithArea.get()).toBe(
            "2 questions and the clock",
        );
        // The clock runs: nothing may go
        ann.clearing.clearForNewArea();
        expect(ann.keys()).toEqual([1, 2]);

        ann.ledger.writeRecords({
            "q:game": { ...clock, foundAt: Date.now() },
        });
        ann.clearing.clearForNewArea();
        expect(ann.keys()).toEqual([]);
        expect(ann.clearing.lostWithArea.get()).toBeNull();
        await all(ann, hal);
        expect(hal.keys()).toEqual([]);
    });

    it("leaves the others their questions when one clears after leaving", async () => {
        const { ann, hal } = await game();
        ann.submitQuestion(1);
        await all(ann, hal);
        ann.leaveRoom();
        expect(ann.keys()).toEqual([1, 2]);
        ann.startNewRound();
        expect(ann.keys()).toEqual([]);
        await all(hal);
        expect(hal.keys()).toEqual([1]);
    });

    it("keeps what was asked for a new game area", async () => {
        const { ann } = await game();
        ann.submitQuestion(1);
        ann.asking.clearQuestions();
        expect(ann.keys()).toEqual([1]);
    });

    it("deletes all drafts for every seeker, and nothing that was asked", async () => {
        const { ann, hal } = await game();
        ann.submitQuestion(1);
        ann.ledger.draftPhoto({ subject: "photo:tree", label: "A tree" });
        ann.ledger.addWaiting({ key: 2 });
        await all(ann, hal);
        expect(ann.asking.erasable.get()).toHaveLength(2);
        ann.asking.eraseQuestions();
        expect(ann.keys()).toEqual([1]);
        expect(ann.ledger.photoDrafts.get()).toEqual([]);
        expect(ann.ledger.waiting.get()).toEqual([]);
        expect(ann.asking.erasable.get()).toEqual([]);
        await all(ann, hal);
        expect(hal.keys()).toEqual([1]);
    });

    it("keeps a thermometer under way when all drafts go", async () => {
        const { ann } = await game();
        ann.ledger.writeRecords({
            "q:travel-2": { key: 2, by: "Ann", at: Date.now() },
        });
        expect(ann.asking.erasable.get()).toEqual([1]);
        ann.asking.eraseQuestions();
        expect(ann.keys()).toEqual([2]);
        expect(ann.ledger.travels.get()).toHaveLength(1);
    });

    it("forgets an open request when the draft is deleted", async () => {
        const { ann } = await game();
        ann.submitQuestion(1);
        ann.asking.deleteQuestion(1);
        ann.takeBackQuestion(1);
        expect(ann.asking.deleteQuestion(1)).toBe("deleted");
        expect(ann.ledger.requests.get()).toEqual([]);
    });

    /* Reported blocks */

    const MIN = 60_000;
    const clock = (more: object = {}) => ({
        size: "medium",
        hidingFrom: serverTime - 60 * MIN,
        hidingMinutes: 30,
        seekFrom: null,
        foundAt: null,
        pauses: [],
        team: "Hal",
        hiders: [],
        ...more,
    });

    /** Without a room: the draft waits, and the report counts at once. */
    const alone = async (records: Record<string, unknown>) => {
        const phone = await newPhone();
        phone.add(1);
        phone.ledger.writeRecords(records);
        phone.ledger.ask({ key: 1 });
        const report = (
            why: "hold" | "hiding" | "paused",
            ago: number,
            lost: "time" | "answer" = "time",
        ) =>
            phone.asking.reportBlock({
                why,
                since: serverTime - ago * MIN,
                lost,
                key: 1,
                minutes: 5,
            });
        const off = () =>
            phone.ledger.penalties.get().reduce((n, p) => n + p.minutes, 0);
        return { phone, report, off };
    };

    it("shortens the answer and takes the rest off", async () => {
        const { phone, report, off } = await alone({
            "q:game": clock(),
            "q:hold": { from: 0, until: null, label: "Curse" },
        });
        report("hold", 10, "answer");
        expect(phone.ledger.hold.get()).toBeNull();
        expect(phone.ledger.records.get()["q:short-1"]).toEqual({
            key: 1,
            minutes: 4,
        });
        expect(off()).toBe(6);
    });

    it("counts nothing twice over two reports", async () => {
        const { phone, report, off } = await alone({
            "q:game": clock(),
            "q:hold": { from: 0, until: null, label: "Curse" },
        });
        report("hold", 3, "answer");
        phone.ledger.writeRecords({
            "q:hold": { from: serverTime, until: null, label: "Next" },
        });
        serverTime += 2 * MIN;
        report("hold", 5, "answer");
        // 3 minutes before, 2 after: 4 fit into the answer
        expect(phone.ledger.records.get()["q:short-1"]).toEqual({
            key: 1,
            minutes: 4,
        });
        expect(off()).toBe(1);
    });

    it("counts hidden time from the true end of the hiding time", async () => {
        const { phone, report, off } = await alone({
            "q:game": clock({ hidingFrom: serverTime - 20 * MIN }),
        });
        report("hiding", 50);
        expect(phone.ledger.gameClock.get()!.seekFrom).toBe(
            serverTime - 20 * MIN,
        );
        expect(off()).toBe(20);
    });

    it("does not count a pause twice", async () => {
        const { phone, report, off } = await alone({
            "q:game": clock({
                pauses: [{ from: serverTime - 10 * MIN, to: null }],
            }),
        });
        report("paused", 30);
        expect(phone.ledger.gameClock.get()!.pauses).toEqual([
            { from: serverTime - 10 * MIN, to: serverTime - 10 * MIN },
        ]);
        expect(off()).toBe(10);
    });

    it("waits for the hiders, and deducts only once", async () => {
        const { ann, hal, ida } = await game();
        ann.ledger.writeRecords({
            "q:game": clock(),
            "q:hold": {
                from: serverTime - 20 * MIN,
                until: serverTime + 2 * MIN,
                label: "Curse",
            },
        });
        ann.ledger.ask({ key: 1 });
        ann.asking.reportBlock({
            why: "hold",
            since: serverTime - 5 * MIN,
            lost: "time",
            key: 1,
            minutes: 5,
        });
        await all(ann, hal, ida);
        expect(ann.ledger.penalties.get()).toEqual([]);
        const { id } = hal.ledger.requests.get()[0];
        // Both hiders agree, after the curse ran out by itself
        serverTime += 10 * MIN;
        hal.asking.agreeRequest(id);
        ida.asking.agreeRequest(id);
        await all(hal, ida, hal, ann);
        expect(ann.ledger.penalties.get()).toMatchObject([{ minutes: 7 }]);

        ann.startNewRound();
        expect(ann.ledger.requests.get()).toEqual([]);
    });

    it("counts a pause resumed before the hiders agree once", async () => {
        const { ann, hal } = await game();
        const from = serverTime - 10 * MIN;
        ann.ledger.writeRecords({
            "q:game": clock({ pauses: [{ from, to: null }] }),
        });
        ann.ledger.ask({ key: 1 });
        ann.asking.reportBlock({
            why: "paused",
            since: serverTime - 5 * MIN,
            lost: "time",
            key: 1,
            minutes: 5,
        });
        await all(ann, hal);
        const resumed = serverTime + 3 * MIN;
        serverTime = resumed + 4 * MIN;
        hal.ledger.writeRecords({
            "q:game": clock({
                hidingFrom: from,
                pauses: [{ from, to: resumed }],
            }),
        });
        const request = hal.ledger.requests.get()[0];
        hal.asking.agreeRequest(request.id);
        const [pause] = hal.ledger.gameClock.get()!.pauses;
        const [{ minutes }] = hal.ledger.penalties.get();
        expect(pause.to).toBeLessThan(resumed);
        expect(minutes).toBe(Math.round((resumed - pause.to!) / MIN));
    });
});

describe("undo of a misclick", () => {
    beforeEach(() => {
        vi.spyOn(Date, "now").mockImplementation(() => serverTime);
        vi.stubGlobal("document", {
            visibilityState: "visible",
            addEventListener: () => {},
            removeEventListener: () => {},
        });
    });

    /** Syncs without the seconds of `all`, which would use the time up. */
    const quick = async (...phones: Phone[]) => {
        for (const phone of phones) {
            serverTime += 100;
            await phone.syncNow();
        }
    };

    /** Question 1 is asked and everyone has it. */
    const asked = async () => {
        const phones = await game();
        const { ann, bob, hal, ida } = phones;
        for (const phone of [ann, bob, hal, ida]) phone.ledger.startLedger();
        ann.submitQuestion(1);
        await quick(ann, bob, hal, ida);
        return phones;
    };
    const stage = (phone: Phone) =>
        phone.stageOf(phone.questions.get().find((q) => q.key === 1)!);

    it("makes a question a draft again, keeping a shorter time", async () => {
        const { ann, bob, hal } = await asked();
        ann.ledger.writeRecords({ "q:short-1": { key: 1, minutes: 2 } });
        await quick(ann, bob);
        expect(bob.undo.undoAsk(1)).toBe(true);
        await quick(bob, ann, hal);
        expect(stage(ann)).toBe("draft");
        expect(hal.keys()).toEqual([]);
        expect(bob.undo.undoAsk(1)).toBe(false);
        serverTime += 5000;
        ann.submitQuestion(1);
        expect(ann.ledger.asks.get()[0].minutes).toBe(3);
    });

    it("makes a photo question a draft again, for the seekers only", async () => {
        const { ann, bob, hal } = await game();
        ann.ledger.askPhoto("photo:tree", "A tree");
        const { key } = ann.ledger.asks.get().at(-1)!;
        await quick(ann, bob, hal);
        expect(ann.undo.undoAsk(key)).toBe(true);
        await quick(ann, bob, hal);
        expect(hal.ledger.askOf(key)).toBeUndefined();
        expect(hal.ledger.photoDrafts.get()).toEqual([]);
        const [draft] = bob.ledger.photoDrafts.get();
        expect(draft.photo).toEqual({ subject: "photo:tree", label: "A tree" });
        // Under a new key, so that it can be answered once sent again
        expect(draft.key).not.toBe(key);
        expect(bob.ledger.ask(draft)).toBe("asked");
        await quick(bob, ann, hal);
        expect(ann.ledger.photoDrafts.get()).toEqual([]);
        hal.ledger.reply(draft.key, "cannot");
        await quick(hal, ann);
        expect(ann.ledger.replyOf(draft.key)?.outcome).toBe("cannot");
    });

    it("keeps photo drafts from the hiders until they are sent", async () => {
        const { ann, bob, hal } = await game();
        const tree = { subject: "photo:tree", label: "SECRET tree" };
        const key = ann.ledger.draftPhoto(tree);
        await quick(ann, bob, hal);
        expect(bob.ledger.draftPhoto(tree)).toBe(key);
        expect(bob.ledger.photoDrafts.get()).toHaveLength(1);
        expect(ann.ledger.askOf(key)).toBeUndefined();
        expect(
            JSON.stringify([
                hal.ledger.records.get(),
                hal.ledger.photoDrafts.get(),
                hal.gameRecordsFor("hider"),
            ]),
        ).not.toMatch(/SECRET|pdraft/);

        // Waiting in line and taken off it again, it is a draft still
        ann.submitQuestion(1);
        const [draft] = ann.ledger.photoDrafts.get();
        expect(ann.ledger.ask(draft)).toBe("queued");
        ann.ledger.unqueue(key);
        expect(ann.ledger.waiting.get()).toEqual([]);
        expect(ann.ledger.photoDrafts.get()).toHaveLength(1);
        ann.takeBackQuestion(1);

        expect(ann.ledger.ask(draft)).toBe("asked");
        await quick(ann, bob, hal);
        expect(hal.ledger.askOf(key)?.subject).toBe("photo:tree");
        expect(bob.ledger.photoDrafts.get()).toEqual([]);
    });

    it("drops photo drafts when deleted and with a new round", async () => {
        const { ann, bob } = await game();
        const photo = (id: string) => ({ subject: `photo:${id}`, label: id });
        const gone = ann.ledger.draftPhoto(photo("tree"));
        ann.ledger.draftPhoto(photo("sky"));
        ann.ledger.dropPhotoDraft(gone);
        await quick(ann, bob);
        expect(bob.ledger.photoDrafts.get().map((d) => d.photo.label)).toEqual([
            "sky",
        ]);
        ann.startNewRound();
        await quick(ann, bob);
        expect(bob.ledger.photoDrafts.get()).toEqual([]);
    });

    it("makes a photo question a draft once the hiders agree", async () => {
        const { ann, hal } = await game();
        ann.ledger.askPhoto("photo:tree", "A tree");
        const { key } = ann.ledger.asks.get().at(-1)!;
        ann.asking.askToTakeBack(key);
        await quick(ann, hal);
        hal.asking.agreeRequest(`back-${key}`);
        await quick(hal, ann);
        expect(ann.ledger.askOf(key)).toBeUndefined();
        expect(ann.ledger.photoDrafts.get()).toHaveLength(1);
    });

    it("refuses a question which is too old or has a reply", async () => {
        const { ann, hal } = await asked();
        // The time to undo, and that to send it
        serverTime += 34_000;
        expect(ann.undo.undoAsk(1)).toBe(false);
        ann.submitQuestion(2);
        await quick(ann, hal);
        hal.ledger.reply(2, "answered", { atDeadline: true, patch: {} });
        await quick(hal, ann);
        expect(ann.undo.askUndoLeft(2)).toBe(0);
    });

    it("lets the seekers win over an answer on its way", async () => {
        const { ann, bob, hal } = await asked();
        hal.updateQuestionData(1, { answered: true, within: false });
        hal.ledger.reply(1, "answered");
        serverTime += 1000;
        ann.undo.undoAsk(1);
        await quick(ann, hal, ann, bob, hal);
        for (const phone of [ann, bob]) {
            expect(stage(phone)).toBe("draft");
            expect(phone.ledger.replies.get()).toEqual([]);
        }
        expect(hal.keys()).toEqual([]);
    });

    it("puts an answer back to waiting and takes another", async () => {
        const { ann, bob, hal, ida } = await asked();
        const at = ann.data(1).submittedAt;
        hal.updateQuestionData(1, { answered: true, within: false });
        hal.ledger.reply(1, "answered");
        hal.ledger.confirmDrawn(1);
        await quick(hal, ann, bob, ida);
        expect(stage(bob)).toBe("answered");
        expect(ida.undo.undoReply(1)).toBe(true);
        await quick(ida, hal, ann, bob);
        for (const phone of [ann, bob, hal, ida]) {
            expect(stage(phone)).toBe("submitted");
            expect(phone.data(1).submittedAt).toBe(at);
            expect(phone.ledger.replyOf(1)).toBeUndefined();
        }
        expect(ann.ledger.blockedNow()).toMatchObject({ why: "waiting" });

        serverTime += 60_000;
        hal.updateQuestionData(1, { answered: true, within: true });
        hal.ledger.reply(1, "answered");
        const sentAt = serverTime;
        await quick(hal, ann);
        expect(ann.data(1)).toMatchObject({ answered: true, within: true });
        expect(ann.ledger.replyOf(1)).toMatchObject({ at: sentAt });
        expect(ann.ledger.replyOf(1)!.drawnAt).toBeDefined();
    });

    it("undoes a held answer until the deadline", async () => {
        const { ann, hal } = await asked();
        hal.ledger.reply(1, "answered", {
            atDeadline: true,
            patch: { within: false },
        });
        await quick(hal, ann);
        serverTime += 3 * 60_000;
        expect(hal.undo.replyUndoLeft(1)).toBeGreaterThan(60_000);
        expect(hal.undo.undoReply(1)).toBe(true);
        await quick(hal, ann);
        expect(ann.ledger.replyOf(1)).toBeUndefined();
    });

    const card = { id: "p1", key: "k", width: 3, height: 4 };
    const picture = { blob: {} as Blob, width: 3, height: 4 };

    it("sends the photo of a veto along", async () => {
        const { ann, hal } = await asked();
        hal.proof.playWithProof(1, "veto", { label: "Vetoed" }, card);
        await quick(hal, ann);
        expect(ann.ledger.replyOf(1)).toMatchObject({
            outcome: "veto",
            proof: card,
        });
    });

    it("plays a card without a photo as before", async () => {
        const { ann, hal } = await asked();
        hal.proof.playWithProof(1, "veto", { label: "Vetoed" });
        await quick(hal, ann);
        expect(ann.ledger.replyOf(1)).toMatchObject({ outcome: "veto" });
        expect(ann.ledger.replyOf(1)).not.toHaveProperty("proof");
        expect(hal.proof.lateProofs.get()[1]).toBeUndefined();
    });

    it("adds a photo which is up later, and nothing else changes", async () => {
        const { ann, hal } = await asked();
        let up: (photo: typeof card) => void = () => {};
        const ref = new Promise<typeof card>((done) => (up = done));
        const upload = { picture, ref };
        hal.proof.playWithProof(1, "randomize", {}, undefined, upload);
        await quick(hal, ann);
        const before = ann.ledger.replyOf(1)!;
        expect(before.outcome).toBe("randomize");
        expect(before.proof).toBeUndefined();
        up(card);
        await ref;
        await quick(hal, ann);
        // The time and the seed decide the notice and the draw
        expect(ann.ledger.replyOf(1)).toEqual({ ...before, proof: card });
    });

    it("keeps the card played when its photo fails", async () => {
        const { ann, hal } = await asked();
        const ref = Promise.reject(new Error("offline"));
        const upload = { picture, ref };
        hal.proof.playWithProof(1, "veto", {}, undefined, upload);
        await ref.catch(() => {});
        await quick(hal, ann);
        expect(ann.ledger.replyOf(1)?.outcome).toBe("veto");
        expect(hal.proof.lateProofs.get()[1].picture).toBe(picture);
    });

    it("takes the photo away with the veto, also a late one", async () => {
        const { ann, hal } = await asked();
        hal.proof.playWithProof(1, "veto", {}, card);
        const { at } = hal.ledger.replyOf(1)!;
        await quick(hal, ann);
        expect(hal.undo.undoReply(1)).toBe(true);
        hal.proof.addReplyProof(1, at, card);
        await quick(hal, ann);
        expect(ann.ledger.replyOf(1)).toBeUndefined();
        serverTime += 1000;
        hal.ledger.reply(1, "veto");
        hal.proof.addReplyProof(1, at, card);
        expect(hal.ledger.replyOf(1)!.proof).toBeUndefined();
    });

    it("undoes a veto, but not once it is too old", async () => {
        const { ann, hal } = await asked();
        hal.ledger.reply(1, "veto");
        await quick(hal, ann);
        expect(hal.undo.undoReply(1)).toBe(true);
        await quick(hal, ann);
        expect(ann.ledger.closedKeys.get().has(1)).toBe(false);
        serverTime += 1000;
        hal.ledger.reply(1, "veto");
        // Time runs only once it is out
        await quick(hal, ann);
        serverTime += 34_000;
        expect(hal.undo.undoReply(1)).toBe(false);
    });

    it("keeps an answer once the seekers asked the next one", async () => {
        const { ann, hal } = await asked();
        hal.ledger.reply(1, "veto");
        await quick(hal, ann);
        serverTime += 1000;
        ann.submitQuestion(2);
        await quick(ann, hal);
        expect(hal.undo.undoReply(1)).toBe(false);
    });

    it("takes off a held answer shown while the undo travels", async () => {
        const { ann, hal } = await asked();
        serverTime = ann.data(1).submittedAt + 5 * 60_000 - 20_000;
        hal.ledger.reply(1, "answered", {
            atDeadline: true,
            patch: { within: false },
        });
        await quick(hal, ann);
        expect(hal.undo.undoReply(1)).toBe(true);
        serverTime += 30_000;
        // Ann has not heard of the undo and shows the answer
        ann.updateQuestionData(1, { answered: true, within: false });
        await quick(hal, ann, ann, hal, ann);
        expect(stage(ann)).toBe("submitted");
        expect(stage(hal)).toBe("submitted");
    });

    it("lets a question which crossed an undo wait its turn", async () => {
        const { ann, bob, hal, ida } = await asked();
        hal.ledger.reply(1, "veto");
        await quick(hal, ann, bob, ida);
        expect(hal.undo.undoReply(1)).toBe(true);
        // Ann has not heard of it yet and asks the next one
        serverTime += 100;
        ann.submitQuestion(2);
        await quick(hal, ann, ann, bob, hal, ida);
        for (const phone of [ann, bob]) {
            expect(stage(phone)).toBe("submitted");
            expect(phone.stageOf(phone.questions.get()[1])).toBe("draft");
            expect(phone.ledger.queue.get()).toMatchObject({ key: 2 });
        }
        expect(hal.keys()).toEqual([1]);
        expect(ida.keys()).toEqual([1]);
        serverTime += 1000;
        hal.ledger.reply(1, "cannot");
        await quick(hal, ann, ann, hal);
        expect(ann.stageOf(ann.questions.get()[1])).toBe("submitted");
        expect(hal.keys()).toEqual([1, 2]);
    });

    it("lasts 30 s unless the house rules say otherwise", async () => {
        const { ann, hal } = await asked();
        expect(ann.undo.askUndoLeft(1)).toBeGreaterThan(0);
        expect(ann.undo.askUndoLeft(1)).toBeLessThanOrEqual(30_000);
        hal.changeHouseRules({ undoSeconds: 60 });
        await quick(hal, ann);
        serverTime += 30_000;
        expect(ann.undo.askUndoLeft(1)).toBeGreaterThan(0);
    });

    it("can be switched off, which keeps the other rules", async () => {
        const { ann, hal } = await asked();
        ann.changeHouseRules({ veto: "again" });
        await quick(ann, hal);
        hal.changeHouseRules({ undoSeconds: 0 });
        await quick(hal, ann);
        expect(ann.undo.askUndoLeft(1)).toBe(0);
        hal.ledger.reply(1, "veto");
        expect(hal.undo.replyUndoLeft(1)).toBe(0);
        ann.changeHouseRules({ photos: { picked: {} } });
        await quick(ann, hal);
        expect(hal.ledger.houseRules.get()).toEqual({
            veto: "again",
            undoSeconds: 0,
            photos: { picked: {} },
        });
    });
});

describe("house rules for answer times", () => {
    beforeEach(() => {
        vi.spyOn(Date, "now").mockImplementation(() => serverTime);
    });

    const minutes = (phone: Phone) =>
        phone.ledger.asks.get().map((a) => a.minutes);

    it("uses the rulebook's times until they are changed", async () => {
        const { ann, hal } = await game();
        ann.submitQuestion(1);
        ann.ledger.askPhoto("photo:tree", "A tree");
        await all(ann, hal);
        expect(minutes(ann)).toEqual([5]);
        hal.ledger.reply(1, "veto");
        await all(hal, ann);
        ann.ledger.askPhoto("photo:tree", "A tree");
        expect(minutes(ann)).toEqual([5, 10]);
    });

    it("keeps the time of what was asked before a change", async () => {
        const { ann, hal } = await game();
        ann.submitQuestion(1);
        await all(ann, hal);
        hal.setAnswerTimes({ minutes: 12, photoMinutes: 3 });
        hal.ledger.reply(1, "cannot");
        await all(hal, ann);
        ann.submitQuestion(2);
        await all(ann, hal);
        for (const phone of [ann, hal]) expect(minutes(phone)).toEqual([5, 12]);
        serverTime += 1000;
        hal.setAnswerTimes({ minutes: undefined, photoMinutes: undefined });
        await all(hal, ann);
        for (const phone of [ann, hal]) expect(minutes(phone)).toEqual([5, 12]);
        expect(ann.ledger.houseRules.get().minutes).toBeUndefined();
    });

    it("applies each late rule on its own, keeping the others", async () => {
        const phone = await newPhone();
        const { cardsFor, hidingTime } = await import("@/lib/game/model");
        phone.changeHouseRules({
            veto: "again",
            undoSeconds: 15,
            noCards: true,
        });
        phone.setAnswerTimes({ minutes: 8 });
        const late = {
            key: 1,
            type: "radius" as const,
            subject: "radius:3",
            label: "Radar",
            at: serverTime,
            minutes: 5,
            cost: 1,
        };
        const clock = {
            size: "medium" as const,
            hidingFrom: serverTime - 60 * 60_000,
            hidingMinutes: 30,
            seekFrom: null,
            foundAt: null,
            pauses: [],
            team: "Hal",
            hiders: [],
        };
        const now = serverTime + 9 * 60_000;
        const check = () => {
            const rules = phone.ledger.houseRules.get();
            return {
                late: hidingTime(clock, [late], [], [], now, rules).late,
                cards: cardsFor(late, undefined, clock, now, rules) !== null,
            };
        };
        expect(check()).toEqual({ late: 4 * 60_000, cards: false });
        phone.changeHouseRules({ clockStops: false });
        expect(check()).toEqual({ late: 0, cards: false });
        phone.changeHouseRules({ clockStops: true, noCards: false });
        expect(check()).toEqual({ late: 4 * 60_000, cards: true });
        expect(phone.ledger.houseRules.get()).toMatchObject({
            veto: "again",
            undoSeconds: 15,
            minutes: 8,
        });
    });

    it("shortens the answer by what is left after an earlier time", async () => {
        const phone = await newPhone();
        phone.add(1);
        phone.ledger.writeRecords({
            "q:short-1": { key: 1, minutes: 3 },
            "q:hold": { from: 0, until: null, label: "Curse" },
        });
        phone.ledger.ask({ key: 1 });
        expect(
            phone.asking.previewBlock({
                why: "hold",
                since: serverTime - 6 * 60_000,
                lost: "answer",
                key: 1,
                minutes: 5,
            }),
        ).toMatchObject({ before: 3, shorter: 1, off: 5 });
    });
});

describe("a thermometer in two sends", () => {
    beforeEach(() => {
        vi.spyOn(Date, "now").mockImplementation(() => serverTime);
        vi.stubGlobal("document", {
            visibilityState: "visible",
            addEventListener: () => {},
            removeEventListener: () => {},
        });
    });

    const begun = async () => {
        const phones = await game();
        const { ann } = phones;
        ann.questions.set([
            ...ann.questions.get(),
            (await import("@/maps/schema")).questionSchema.parse({
                id: "thermometer",
                key: 3,
                data: {
                    latA: 49.6,
                    lngA: 6.1,
                    latB: 49.6,
                    lngB: 6.12,
                    distance: { value: 1, unit: "kilometers" },
                    answered: false,
                },
            }),
        ]);
        expect(ann.travel.startTravel(3)).toBe(true);
        await all(...[phones.ann, phones.hal]);
        return phones;
    };

    it("tells the hiders of the start, without a question", async () => {
        const { ann, hal } = await begun();
        expect(hal.ledger.travels.get()).toMatchObject([
            { key: 3, from: { lat: 49.6, lng: 6.1 } },
        ]);
        expect(hal.ledger.askOf(3)).toBeUndefined();
        expect(ann.stageOf(ann.questions.get().at(-1)!)).toBe("draft");
        // Shown although the hiders have no question for it
        const { runningTravels } = await import(
            "@/components/game/RunningThermometers"
        );
        const all3 = hal.ledger.travels.get();
        expect(runningTravels(all3, hal.questions.get(), false)).toEqual(all3);
        expect(runningTravels(all3, hal.questions.get(), true)).toEqual([]);
        expect(runningTravels(all3, ann.questions.get(), false)).toEqual(all3);
        ann.travel.cancelTravel(3);
        expect(ann.ledger.travels.get()).toEqual([]);
    });

    it("says how much is missing and asks with the end", async () => {
        const { ann, hal } = await begun();
        const travel = ann.travel.travelOf(3)!;
        const short = ann.travel.metersShort(travel, {
            lat: 49.6,
            lng: 6.105,
        });
        expect(short).toBeGreaterThan(500);
        ann.updateQuestionData(3, { latB: 49.6, lngB: 6.12 });
        serverTime += 600_000;
        expect(ann.travel.sendEnd(3)).toBe(true);
        await all(ann, hal);
        expect(ann.ledger.travels.get()).toEqual([]);
        expect(ann.data(3)).toMatchObject({ lngA: 6.1, lngB: 6.12 });
        expect(hal.ledger.askOf(3)).toMatchObject({
            subject: "thermometer:1kilometers",
        });
        expect(hal.ledger.askOf(3)!.at).toBeGreaterThanOrEqual(
            serverTime - 30_000,
        );
    });
});

describe("stations during a game", () => {
    it("only change once the other side agrees", async () => {
        const { ann, hal } = await game();
        ann.publishRecords({
            "q:game": {
                size: "medium",
                hidingFrom: 0,
                hidingMinutes: 1,
                seekFrom: null,
                foundAt: null,
                pauses: [],
                team: "Hal",
                hiders: [],
            },
        });
        await all(ann, hal);
        expect(
            ann.asking.requestStations({ off: ["node/1"] }, "Leave out"),
        ).toBe("asked");
        expect(ann.disabledStations.get()).toEqual([]);
    }, 30_000);
});

describe("playing with one side or without the room", () => {
    beforeEach(() => {
        vi.spyOn(Date, "now").mockImplementation(() => serverTime);
        vi.stubGlobal("document", {
            visibilityState: "visible",
            addEventListener: () => {},
            removeEventListener: () => {},
        });
    });

    const tap = (phone: Phone, key: number, id: "yes" | "no") =>
        phone.manual.offerAnswer(
            key,
            id,
            id === "yes" ? "Inside" : "Outside",
            () => {
                throw new Error("Must not be written on the question");
            },
        );
    const written = (phone: Phone, within: boolean) =>
        vi.waitFor(() =>
            expect(phone.data(1)).toMatchObject({ answered: true, within }),
        );
    const goAlone = (phone: Phone, absent: "seekers" | "hiders") =>
        phone.ledger.writeRecords({
            "q:solo": { absent, by: "Ann", at: serverTime },
        });
    const numbers = (phone: Phone) =>
        Object.fromEntries(phone.numbering.numbersOf(phone.questions.get()));

    it("only tries an answer on a draft, on this phone", async () => {
        const { ann, bob, hal } = await game();
        const before = numbers(ann);
        tap(ann, 1, "yes");
        expect(ann.manual.triedAnswers.get()).toEqual({ 1: "yes" });
        expect(ann.manual.canPickAnswer(1)).toBe(false);
        await all(ann, bob, hal);
        expect(ann.data(1)).toMatchObject({ answered: false });
        expect(ann.ledger.asks.get()).toEqual([]);
        expect(numbers(ann)).toEqual(before);
        expect(bob.manual.triedAnswers.get()).toEqual({});
        expect(bob.data(1).answered).toBe(false);
        expect(hal.keys()).toEqual([]);

        tap(ann, 1, "yes");
        expect(ann.manual.triedAnswers.get()).toEqual({});
        tap(ann, 1, "no");
        ann.submitQuestion(1);
        expect(ann.manual.triedAnswers.get()).toEqual({});
    });

    /** Question 1 is asked, the hiders drop out and Ann types "Outside" in. */
    const enteredGame = async () => {
        const phones = await game();
        const { ann, bob, hal } = phones;
        ann.ledger.startLedger();
        ann.submitQuestion(1);
        await all(ann, bob, hal);
        hal.net.online = false;
        expect(tap(ann, 1, "no")).toBe(false);
        ann.manual.enterAnswer(1);
        tap(ann, 1, "no");
        await written(ann, false);
        await all(ann, bob);
        return phones;
    };

    it("counts an entered answer at once, and the game goes on", async () => {
        const { ann, bob, hal } = await enteredGame();
        expect(bob.data(1)).toMatchObject({ answered: true, within: false });
        expect(bob.ledger.replyOf(1)).toMatchObject({ entered: "Ann" });
        expect(ann.ledger.blockedNow()).toBeNull();
        expect(ann.submitQuestion(2)).toBe(true);

        // Still to be changed, and taken off with a second tap
        ann.manual.offerAnswer(1, null, "", () => {});
        await vi.waitFor(() => expect(ann.data(1).answered).toBe(false));
        tap(ann, 1, "no");
        await written(ann, false);

        serverTime += 60 * 60_000;
        hal.net.online = true;
        await all(ann, hal);
        expect(hal.data(1)).toMatchObject({ answered: true, within: false });
        hal.ledger.confirmEntered(1);
        await all(hal, ann, bob, ann);
        for (const phone of [ann, bob]) {
            const told = phone.ledger.replyOf(1)!;
            expect(told.entered).toBeUndefined();
            // Not late, however long the confirmation took
            expect(told.at).toBeLessThan(serverTime - 59 * 60_000);
            expect(phone.data(1)).toMatchObject({ within: false });
        }
        expect(ann.manual.offerAnswer(1, "yes", "Inside", () => {})).toBe(
            false,
        );
    });

    it("follows the hiders when they correct an entered answer", async () => {
        const { ann, bob, hal } = await enteredGame();
        ann.ledger.withdrawEntered(1);
        tap(ann, 1, "no");
        await written(ann, false);
        hal.net.online = true;
        await all(ann, hal);
        hal.control.sendChosen(1, {
            answerId: "yes",
            label: "Inside",
            radius: 0.5,
            unit: "kilometers",
        });
        await vi.waitFor(() =>
            expect(hal.ledger.replyOf(1)?.label).toBe("Inside"),
        );
        await all(hal, ann, bob, ann, bob);
        for (const phone of [ann, bob]) {
            expect(phone.data(1)).toMatchObject({ within: true });
            expect(phone.ledger.replyOf(1)?.entered).toBeUndefined();
        }
    });

    it("amends the reply when a hider corrects a sent answer", async () => {
        const { ann, hal } = await game();
        ann.ledger.startLedger();
        ann.submitQuestion(1);
        await all(ann, hal);
        const send = (answerId: string, label: string) =>
            hal.control.sendChosen(1, {
                answerId,
                label,
                radius: 0.5,
                unit: "kilometers",
            });
        send("yes", "Inside");
        await vi.waitFor(() =>
            expect(hal.ledger.replyOf(1)?.label).toBe("Inside"),
        );
        await all(hal, ann, ann);
        send("no", "Outside");
        await vi.waitFor(() =>
            expect(hal.ledger.replyOf(1)?.label).toBe("Outside"),
        );
        await all(hal, ann, ann);
        expect(ann.ledger.replyOf(1)?.label).toBe("Outside");
        expect(ann.data(1).within).toBe(false);
    });

    it("prefers the hiders' own answer, also one sent late", async () => {
        const { ann, bob, hal } = await game();
        ann.ledger.startLedger();
        ann.submitQuestion(1);
        await all(ann, bob, hal);
        hal.net.online = false;
        hal.ledger.reply(1, "answered", {
            patch: { within: true },
            label: "Inside",
        });
        serverTime += 60_000;
        ann.manual.enterAnswer(1);
        tap(ann, 1, "no");
        await written(ann, false);
        hal.net.online = true;
        await all(ann, hal, ann);
        await written(ann, true);
        await all(ann, bob);
        expect(bob.data(1).within).toBe(true);
        expect(ann.ledger.replyOf(1)?.entered).toBeUndefined();
    });

    it("never numbers an answer first which was not sent", async () => {
        const { ann } = await game();
        ann.updateQuestionData(1, { answered: true, within: true });
        ann.submitQuestion(2);
        expect(numbers(ann)).toEqual({ 2: 1, 1: 2 });
    });

    it("keeps the order of questions answered before the room", async () => {
        const ann = await newPhone();
        ann.add(1);
        ann.add(2);
        ann.updateQuestionData(1, { answered: true, within: true });
        ann.startRoomLoop();
        await ann.startRoom("Ann");
        ann.submitQuestion(2);
        expect(numbers(ann)).toEqual({ 1: 1, 2: 2 });
    });

    it("lets seekers enter answers while the hiders are away", async () => {
        const { ann, bob } = await game();
        ann.ledger.startLedger();
        ann.submitQuestion(1);
        goAlone(ann, "hiders");
        tap(ann, 1, "no");
        await vi.waitFor(() =>
            expect(ann.data(1)).toMatchObject({
                answered: true,
                within: false,
            }),
        );
        await all(ann, bob);
        expect(bob.data(1).answered).toBe(true);

        ann.startNewRound();
        await all(ann, bob);
        expect(bob.ledger.solo.get()).toBeNull();
    });

    it("lets a hider ask for seekers who are away", async () => {
        const { ann, hal, ida } = await game();
        hal.add(7);
        // Not without it: hiders ask nothing
        expect(hal.askForSeekers(hal.questions.get()[0])).toBe(false);
        expect(hal.keys()).toEqual([]);

        goAlone(hal, "seekers");
        await all(hal, ida);
        hal.add(7);
        await all(hal, ann);
        hal.updateQuestionData(7, { radius: 5 });
        await all(hal, ann);
        expect(hal.keys()).toEqual([7]);
        expect(hal.data(7).radius).toBe(5);
        expect(ann.keys()).toEqual([1, 2]);

        expect(hal.askForSeekers(hal.questions.get()[0])).toBe(true);
        await all(hal, ida, ann);
        for (const phone of [hal, ida]) expect(phone.keys()).toEqual([7]);
        expect(ida.stageOf(ida.questions.get()[0])).toBe("submitted");
        expect(ann.data(7)).toMatchObject({ radius: 5 });
        expect(hal.ledger.asks.get()).toHaveLength(1);
        hal.updateQuestionData(7, { answered: true, within: false });
        await all(hal, ida);
        expect(ida.data(7)).toMatchObject({ answered: true, within: false });
    });

    it("keeps the game for a seeker who plays on alone", async () => {
        const { ann, hal, id, key } = await game();
        ann.ledger.startLedger();
        ann.submitQuestion(1);
        await all(ann, hal);
        hal.ledger.reply(1, "answered", {
            atDeadline: true,
            patch: { within: false },
        });
        ann.ledger.writeRecords({ "q:queue": { key: 2 } });
        await all(hal, ann);
        ann.continueAlone();

        expect(ann.room.get()).toBeNull();
        expect(ann.keys()).toEqual([1, 2]);
        expect(ann.ledger.replyOf(1)).toBeDefined();
        expect(ann.ledger.queue.get()).toMatchObject({ key: 2 });
        // Still held back until its time
        expect(ann.data(1).answered).toBe(false);
        serverTime += 10 * 60_000;
        ann.ledger.writeRecords({ "q:queue": null });
        await vi.waitFor(() => expect(ann.data(1).answered).toBe(true));

        await ann.joinRoom(id, key, "Ann");
        expect(ann.keys()).toContain(1);
        expect(ann.stageOf(ann.questions.get()[0])).not.toBe("draft");
    });

    it("takes along for a hider only what a hider may see", async () => {
        const { ann, hal } = await game();
        ann.submitQuestion(1);
        ann.ledger.writeRecords({
            "q:queue": { key: 2 },
            "q:ignored-1": true,
        });
        await all(ann, hal);
        hal.ledger.reply(1, "veto");
        hal.continueAlone();
        expect(hal.keys()).toEqual([1]);
        const kept = Object.keys(hal.ledger.records.get());
        expect(kept).toContain("q:reply-1");
        expect(kept.filter((k) => /queue|ignored|^q:\d/.test(k))).toEqual([]);
    });

    it("shares what seekers ignore with seekers only", async () => {
        vi.spyOn(Date, "now").mockImplementation(() => serverTime);
        const { ann, bob, hal } = await game();
        ann.submitQuestion(1);
        await all(ann, hal);
        // Only one is open at a time, and hiders see no other
        hal.ledger.reply(1, "cannot");
        await all(hal, ann);
        ann.submitQuestion(2);
        await all(ann, bob, hal);
        ann.updateQuestionData(1, { hidden: true });
        bob.updateQuestionData(2, { hidden: true });
        await all(ann, bob, ann, hal);
        for (const phone of [ann, bob]) {
            expect([phone.data(1).hidden, phone.data(2).hidden]).toEqual([
                true,
                true,
            ]);
        }
        expect([hal.data(1).hidden, hal.data(2).hidden]).toEqual([
            false,
            false,
        ]);
        // A hider's answer does not undo it
        hal.updateQuestionData(1, { answered: true, within: true });
        await all(hal, ann, bob, ann);
        expect(bob.data(1)).toMatchObject({ hidden: true, answered: true });

        const carl = await newPhone();
        await carl.joinRoom(ann.room.get()!.id, ann.room.get()!.key, "Carl");
        expect(carl.data(1).hidden).toBe(true);

        bob.updateQuestionData(1, { hidden: false });
        await all(bob, ann, hal, bob);
        expect(ann.data(1).hidden).toBe(false);
        expect(ann.data(2).hidden).toBe(true);

        bob.role("hider");
        expect(bob.data(2).hidden).toBe(false);
        await all(bob, ann);
        expect(ann.data(2).hidden).toBe(true);
    });
});
