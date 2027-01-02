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
    const rules = await import("@/lib/game/clock");
    const lateClock = await import("@/lib/game/lateClock");
    const flags = await import("@/lib/game/flags");
    const { questionSchema } = await import("@/maps/schema");
    const flow = await import("@/lib/game/flow");
    const edition = await import("@/lib/edition");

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
        asking,
        flow,
        rules,
        lateClock,
        flags,
        edition,
        undo,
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

/** Ann and Bob seek, Hal hides; all keep their game size in step. */
async function game() {
    const ann = await newPhone();
    ann.polyGeoJSON.set(box());
    ann.startRoomLoop();
    ann.flow.startSetupSync();
    const { id, key } = await ann.startRoom("Ann");
    const join = async (name: string, role: "seeker" | "hider") => {
        const phone = await newPhone();
        phone.role(role);
        phone.startRoomLoop();
        phone.flow.startSetupSync();
        await phone.joinRoom(id, key, name);
        return phone;
    };
    const bob = await join("Bob", "seeker");
    const hal = await join("Hal", "hider");
    await all(ann, bob, hal, ann);
    const idOf = (phone: Phone) => phone.room.get()!.clientId;
    return { ann, bob, hal, id, idOf };
}

const all = async (...phones: Phone[]) => {
    for (const phone of phones) await phone.sync();
};

const state = (phone: Phone) =>
    phone.flow.agreementState(
        phone.players.get(),
        phone.ledger.roundPlan.get()?.hiders ?? [],
        phone.ledger.agreements.get(),
        phone.flow.setupNow.get(),
    );

/** Hal hides, both sides agree and the hiding time starts. */
async function started() {
    const phones = await game();
    const { ann, bob, hal, idOf } = phones;
    ann.flow.toggleHider(idOf(hal));
    await all(ann, bob, hal);
    hal.flow.agree();
    bob.flow.agree();
    await all(hal, bob, ann);
    expect(ann.flow.startRound()).toBe(true);
    await all(ann, bob, hal);
    return phones;
}

beforeEach(() => {
    serverTime = 1_000_000;
    rooms = new Map();
    vi.stubGlobal("fetch", () => {
        throw new Error("No network in tests");
    });
});

describe("set-up", () => {
    it("starts only once both sides agreed to the set-up of now", async () => {
        const { ann, bob, hal, idOf } = await game();
        ann.flow.toggleHider(idOf(hal));
        await all(ann, bob, hal);
        expect(bob.flow.planRole(bob.ledger.roundPlan.get(), idOf(hal))).toBe(
            "hider",
        );
        expect(bob.flow.planRole(bob.ledger.roundPlan.get(), idOf(bob))).toBe(
            "seeker",
        );
        expect(hal.flow.setupNow.get()).toBe(ann.flow.setupNow.get());

        bob.flow.agree();
        await all(bob, ann, hal);
        expect(state(ann)).toMatchObject({ seekersOk: true, ready: false });
        expect(state(ann).waiting.map((p) => p.name)).toEqual(["Ann", "Hal"]);
        expect(ann.flow.startRound()).toBe(false);

        hal.flow.agree();
        await all(hal, ann, bob);
        expect(state(ann).ready).toBe(true);

        const before = ann.flow.setupNow.get();
        ann.hidingRadius.set(0.8);
        await all(ann, bob, hal);
        expect(state(hal).ready).toBe(false);
        expect(hal.flow.setupChanges(before, hal.flow.setupNow.get())).toEqual([
            "Zone radius",
        ]);
    }, 30_000);

    it("shares the game size", async () => {
        const { ann, bob, hal } = await game();
        ann.edition.gameSize.set("large");
        await all(ann, bob, hal);
        expect(bob.edition.gameSize.get()).toBe("large");
        expect(hal.edition.gameSize.get()).toBe("large");
    }, 30_000);

    it("starts with the planned hiders and clears the plan", async () => {
        const { bob, hal, idOf } = await started();
        const clock = bob.ledger.gameClock.get()!;
        expect(clock.hiders).toEqual([{ clientId: idOf(hal), name: "Hal" }]);
        expect(clock.hidingMinutes).toBe(60);
        expect(bob.ledger.roundPlan.get()).toBeNull();
    }, 30_000);

    it("keeps the agreed hiding time and drops old agreements", async () => {
        const { ann, bob, hal, idOf } = await game();
        ann.flow.toggleHider(idOf(hal));
        ann.flow.agree();
        ann.flow.writePlan({ minutes: 25 });
        await all(ann, bob, hal);
        hal.flow.agree();
        bob.flow.agree();
        await all(hal, bob, ann);
        expect(ann.flow.startRound()).toBe(true);
        ann.rules.addHidingTime(10);
        await all(ann, bob, hal);
        hal.rules.startSeekingNow();
        hal.rules.found();
        hal.rules.saveResult({ bonusMinutes: 0 });
        await all(hal, ann, bob);
        bob.flow.nextRound([idOf(bob)]);
        await all(bob, ann, hal);
        for (const phone of [ann, bob, hal]) {
            const plan = phone.ledger.roundPlan.get();
            expect(plan).toMatchObject({ minutes: 25, hiders: [idOf(bob)] });
            // Ann had agreed to 60 minutes only
            expect(
                phone.ledger.agreements
                    .get()
                    .map((a) => a.name)
                    .sort(),
            ).toEqual(["Bob", "Hal"]);
            for (const a of phone.ledger.agreements.get()) {
                expect(a.what).toBe(phone.flow.setupNow.get());
            }
        }
    }, 30_000);

    it("keeps the hiding time without hiders chosen", async () => {
        const { flow, ledger, rules } = await newPhone();
        rules.startHiding({ minutes: 25, team: "x" });
        flow.newRound();
        expect(ledger.roundPlan.get()).toMatchObject({
            hiders: [],
            minutes: 25,
        });
    });

    it("says stations and hiders in words", async () => {
        const { flow, rules } = await newPhone();
        expect(
            flow.stationKinds([
                "[railway=station]",
                "[railway=halt]",
                "[railway=tram_stop]",
                "[highway=bus_stop]",
            ]),
        ).toBe("Train, tram and bus stops");
        expect(flow.stationKinds(["[railway=station]"])).toBe("Train stations");
        expect(flow.stationKinds([])).toBe("");
        expect(rules.hidesText("Hiders")).toBe("Hiders hide");
        expect(rules.hidesText("Ann")).toBe("Ann hides");
        expect(rules.hidesText("Hal and Ann")).toBe("Hal and Ann hide");
        // A chosen name is one team, also without a list of hiders
        const team = rules.hidersText({ team: "Team Blue", hiders: [] });
        expect(rules.hidesText(team)).toBe("Team Blue hides");
    });

    it("suggests the next hider in turn", async () => {
        const { flow } = await newPhone();
        const list = ["Ann", "Bob", "Hal"].map((name) => ({
            clientId: name,
            name,
        }));
        const run = (name: string, at: number) => ({
            id: String(at),
            team: name,
            names: [name],
            total: at,
            hidden: at,
            bonus: 0,
            penalty: 0,
            at,
        });
        expect(flow.suggestNextHiders(list, [run("Ann", 1)], ["Ann"])).toEqual([
            "Bob",
        ]);
        expect(
            flow.suggestNextHiders(
                list,
                [run("Hal", 1), run("Ann", 2), run("Bob", 3)],
                ["Bob"],
            ),
        ).toEqual(["Hal"]);
        // Ann is first: not again, though she hid longest ago
        const names = list.map((p) => p.name).filter((n) => n !== "Ann");
        expect(
            flow.suggestNextHiders(
                list,
                [
                    { ...run("Ann", 1), total: 99 },
                    ...names.map((n, i) => run(n, 2 + i)),
                ],
                [names[names.length - 1]],
            ),
        ).toEqual([names[0]]);
        const board = flow.leaderboard([run("Ann", 5), run("Bob", 9)], "9");
        expect(board.newBest).toBe(true);
        expect(board.rows.map((r) => [r.rank, r.current])).toEqual([
            [1, true],
            [2, false],
        ]);
    });
});

describe("the set-up text", () => {
    it("covers the curse cards, which a reset of the games keeps", async () => {
        const phone = await newPhone();
        const before = phone.flow.setupNow.get();
        phone.ledger.writeRecords({
            "q:deck": {
                cards: [{ number: "1", name: "A", task: "B" }],
                by: "Ann",
                at: 1,
            },
        });
        expect(
            phone.flow.setupChanges(before, phone.flow.setupNow.get()),
        ).toEqual(["Curse cards"]);
        phone.flow.resetGames();
        expect(phone.ledger.curseDeck.get()?.cards).toHaveLength(1);
    }, 30_000);

    it("counts the bonus factor of the moment of finding", async () => {
        const { factorAt } = (await newPhone()).rules;
        const curse = {
            id: "a",
            name: "Tiny",
            task: "",
            at: 10,
            until: null,
            blocks: false,
            bonusFactor: 1.5,
        };
        expect(factorAt([curse], 20)).toBe(1.5);
        expect(factorAt([curse], 5)).toBe(1);
        expect(factorAt([{ ...curse, liftedAt: 30 }], 20)).toBe(1.5);
        expect(factorAt([{ ...curse, liftedAt: 15 }], 20)).toBe(1);
    });
});

describe("locked during a game", () => {
    it("changes rules and stations only by agreement", async () => {
        const { ann, bob, hal } = await started();
        expect(ann.ledger.isLocked.get()).toBe(true);
        expect(ann.asking.requestRules({ edge: "zone" }, "Edge")).toBe("asked");
        expect(
            ann.asking.requestStations({ off: ["node/1"] }, "Stations"),
        ).toBe("asked");
        await all(ann, bob, hal);
        expect(hal.ledger.houseRules.get().edge).toBeUndefined();
        for (const r of hal.ledger.requests.get()) {
            hal.asking.agreeRequest(r.id);
        }
        await all(hal, ann, bob);
        for (const phone of [ann, bob, hal]) {
            expect(phone.ledger.houseRules.get().edge).toBe("zone");
            expect(phone.disabledStations.get()).toEqual(["node/1"]);
        }
    }, 30_000);

    it("changes tentacles by agreement, and drops the old rule", async () => {
        const { ann, bob, hal } = await game();
        ann.rules.changeHouseRules({ smallTentacles: true });
        await all(ann, bob, hal);
        ann.rules.startHiding({ minutes: 1, team: "x" });
        await all(ann, hal);
        const change = {
            tentacles: "near",
            tentacleNear: { value: 3, unit: "kilometers" },
            smallTentacles: undefined,
        } as const;
        expect(ann.asking.requestRules(change, "Tentacles")).toBe("asked");
        await all(ann, hal);
        expect(hal.ledger.houseRules.get().tentacles).toBeUndefined();
        hal.asking.agreeRequest(hal.ledger.requests.get()[0].id);
        await all(hal, ann);
        const rules = ann.ledger.houseRules.get();
        expect(rules).toMatchObject({
            tentacles: "near",
            tentacleNear: { value: 3, unit: "kilometers" },
        });
        expect(rules.smallTentacles).toBeUndefined();
    }, 30_000);

    it("can go back to the rulebook by agreement", async () => {
        const { ann, bob, hal } = await game();
        expect(ann.asking.requestRules({ minutes: 9 }, "9 min")).toBe(
            "changed",
        );
        await all(ann, bob, hal);
        ann.rules.startHiding({ minutes: 1, team: "x" });
        await all(ann, hal);
        ann.asking.requestRules({ minutes: undefined }, "Rulebook");
        await all(ann, hal);
        hal.asking.agreeRequest(hal.ledger.requests.get()[0].id);
        await all(hal, ann);
        expect(ann.ledger.houseRules.get().minutes).toBeUndefined();
        expect(ann.ledger.houseRules.get().minutesBefore).toHaveLength(2);
    }, 30_000);
});

describe("the end", () => {
    it("saves one result, whoever saves", async () => {
        const { ann, bob, hal } = await started();
        expect(hal.rules.startSeekingNow()).toBe(true);
        expect(hal.rules.found()).toBe(true);
        await all(hal, ann, bob);
        expect(hal.rules.saveResult({ bonusMinutes: 5 })).toBe(true);
        expect(bob.rules.saveResult({ bonusMinutes: 0 })).toBe(true);
        await all(hal, bob, ann, hal);
        for (const phone of [ann, bob, hal]) {
            expect(phone.ledger.results.get()).toHaveLength(1);
        }
        expect(ann.ledger.results.get()).toEqual(hal.ledger.results.get());
        expect(ann.rules.saveResult({ bonusMinutes: 1 })).toBe(false);
    }, 30_000);

    it("resets the games for everybody and keeps the rest", async () => {
        const { ann, bob, hal } = await started();
        ann.rules.startSeekingNow();
        expect(ann.rules.found()).toBe(true);
        ann.rules.saveResult({ bonusMinutes: 0 });
        ann.rules.changeHouseRules({ edge: "zone" });
        ann.disabledStations.set(["node/1"]);
        await all(ann, bob, hal);
        hal.flow.resetGames();
        await all(hal, ann, bob, hal);
        for (const phone of [ann, bob, hal]) {
            expect(phone.ledger.gameClock.get()).toBeNull();
            expect(phone.ledger.results.get()).toEqual([]);
            expect(phone.ledger.agreements.get()).toEqual([]);
            expect(phone.ledger.houseRules.get().edge).toBe("zone");
            expect(phone.disabledStations.get()).toEqual(["node/1"]);
            expect(phone.room.get()).not.toBeNull();
        }
    }, 30_000);

    it("resets everything on this phone only", async () => {
        const { ann, hal } = await game();
        const stored = new Set(["questions", "hider", "room", "other-app"]);
        const reload = vi.fn();
        hal.flow.resetEverything(reload, [
            { removeItem: (key: string) => void stored.delete(key) },
        ]);
        expect(reload).toHaveBeenCalled();
        expect([...stored]).toEqual(["other-app"]);
        expect(hal.room.get()).toBeNull();
        expect(ann.room.get()).not.toBeNull();
    }, 30_000);
});

describe("effects", () => {
    it("never hand on what a scroll returns, which may be a promise", () => {
        const files = import.meta.glob("../src/**/*.tsx", {
            query: "?raw",
            import: "default",
            eager: true,
        }) as Record<string, string>;
        const bad = Object.keys(files).filter((path) =>
            /useEffect\(\s*\(\)\s*=>(?!\s*\{)[^;]{0,120}?scroll(IntoView|To|By)\(/.test(
                files[path],
            ),
        );
        expect(Object.keys(files).length).toBeGreaterThan(20);
        expect(bad).toEqual([]);
    });
});

describe("what changed, in words", () => {
    it("names the rule and the new value", async () => {
        const { ruleChangeText } = await import("@/lib/game/flow");
        const { DEFAULT_RULES } = await import("@/lib/game/model");
        expect(ruleChangeText(DEFAULT_RULES, { minutes: 10 }, "medium")).toBe(
            "time to answer 5 > 10 min",
        );
        expect(
            ruleChangeText(DEFAULT_RULES, { undoSeconds: 15 }, "medium"),
        ).toBe("undo time 30 > 15 s");
        expect(
            ruleChangeText(DEFAULT_RULES, { tentacles: "both" }, "medium"),
        ).toBe("tentacles 2 km > 2 + 25 km");
    });
});

describe("a clock which stopped for a late answer", () => {
    const MIN = 60_000;
    /** The times as the end screen counts them, in minutes. */
    const times = (phone: Phone) => {
        const { hidden, late } = phone.rules.resultTimes(
            phone.ledger.gameClock.get()!,
            0,
        );
        return [hidden, late].map((ms) => Math.round(ms / MIN));
    };
    const stands = (phone: Phone) =>
        phone.lateClock.stoppingNow().map((a) => a.key);
    /** Not `sync`, which lets time pass. */
    const settle = async (...phones: Phone[]) => {
        for (const phone of [...phones, ...phones]) await phone.syncNow();
    };
    /** Everybody seeks since now, and question 1 is asked. */
    async function asked() {
        vi.spyOn(Date, "now").mockImplementation(() => serverTime);
        const phones = await started();
        const { ann, bob, hal } = phones;
        hal.rules.startSeekingNow();
        await settle(hal, ann, bob);
        ann.add(1);
        expect(ann.ledger.ask({ key: 1 })).toBe("asked");
        await settle(ann, bob, hal);
        return phones;
    }
    const answer = async (phone: Phone, key: number) => {
        phone.ledger.reply(key, "cannot");
        await settle(phone);
    };

    it("runs on after Resume, and not twice off for one question", async () => {
        const { ann, bob, hal } = await asked();
        const everybody = [ann, bob, hal];
        serverTime += 4 * MIN;
        expect(everybody.map(stands)).toEqual([[], [], []]);
        expect(ann.lateClock.resumeLate()).toBe(false);
        // Three minutes late: they stay off
        serverTime += 4 * MIN;
        expect(everybody.map(stands)).toEqual([[1], [1], [1]]);
        expect(everybody.map(times)).toEqual([
            [5, 3],
            [5, 3],
            [5, 3],
        ]);
        expect(hal.lateClock.resumeLate()).toBe(true);
        await settle(hal, ann, bob);
        serverTime += 10 * MIN;
        expect(everybody.map(stands)).toEqual([[], [], []]);
        expect(everybody.map(times)).toEqual([
            [15, 3],
            [15, 3],
            [15, 3],
        ]);
        // Never part of the record, so that nothing of it is kept twice
        hal.rules.pauseGame();
        hal.rules.resumeGame();
        expect(hal.ledger.records.get()["q:game"]).not.toHaveProperty(
            "resumed",
        );
        // Everybody reads who it was
        for (const phone of everybody) {
            expect(phone.flags.flags.get()).toMatchObject([
                { title: "Hiding clock resumed", by: "Hal", all: true, key: 1 },
            ]);
        }
        // Answered as usual: still late, and no more time is lost
        await answer(hal, 1);
        await settle(ann, bob);
        serverTime += MIN;
        expect(everybody.map(times)).toEqual([
            [16, 3],
            [16, 3],
            [16, 3],
        ]);
        const { cardsFor } = await import("@/lib/game/model");
        const clock = hal.ledger.gameClock.get();
        const [ask] = hal.ledger.asks.get();
        const told = hal.ledger.replyOf(1);
        expect(
            cardsFor(ask, told, clock, serverTime, {
                veto: "block",
                noCards: true,
            }),
        ).toBeNull();
        // The next one stops it again
        ann.add(2);
        expect(ann.ledger.ask({ key: 2 })).toBe("asked");
        await settle(ann, hal, bob);
        serverTime += 7 * MIN;
        expect(everybody.map(stands)).toEqual([[2], [2], [2]]);
        expect(times(bob)).toEqual([21, 5]);
        // The result counts the same
        expect(ann.rules.found()).toBe(true);
        await settle(ann, hal, bob);
        serverTime += 30 * MIN;
        expect(everybody.map(times)).toEqual([
            [21, 5],
            [21, 5],
            [21, 5],
        ]);
    });

    it("cannot be resumed if the house rules say so", async () => {
        const { ann, hal } = await asked();
        ann.changeHouseRules({ lateResume: false });
        serverTime += 6 * MIN;
        await settle(ann, hal);
        expect(ann.lateClock.resumeLate()).toBe(false);
        expect(hal.lateClock.resumeLate()).toBe(false);
        expect(hal.lateClock.stoppingNow()).toHaveLength(1);
    });

    it("counts the first of two taps on all phones, in any order", async () => {
        const { ann, bob, hal } = await asked();
        serverTime += 6 * MIN;
        // Ann has no signal when she taps, Hal taps four minutes later
        ann.net.online = false;
        expect(ann.lateClock.resumeLate()).toBe(true);
        serverTime += 4 * MIN;
        expect(hal.lateClock.resumeLate()).toBe(true);
        await settle(hal, bob);
        expect(times(bob)).toEqual([5, 5]);
        ann.net.online = true;
        await settle(ann, hal, bob);
        await settle(ann);
        expect([ann, bob, hal].map(times)).toEqual([
            [9, 1],
            [9, 1],
            [9, 1],
        ]);
        // The round note names who the clock goes by
        const names = (p: Phone) => p.flags.flags.get().map((f) => f.by);
        expect([ann, bob, hal].map(names)).toEqual([["Ann"], ["Ann"], ["Ann"]]);
        // The other way round
        const again = await asked();
        serverTime += 6 * MIN;
        expect(again.hal.lateClock.resumeLate()).toBe(true);
        again.ann.net.online = false;
        serverTime += 4 * MIN;
        expect(again.ann.lateClock.resumeLate()).toBe(true);
        await settle(again.hal, again.bob);
        again.ann.net.online = true;
        await settle(again.ann, again.hal, again.bob);
        await settle(again.ann);
        expect([again.ann, again.bob, again.hal].map(times)).toEqual([
            [9, 1],
            [9, 1],
            [9, 1],
        ]);
        expect([again.ann, again.bob, again.hal].map(names)).toEqual([
            ["Hal"],
            ["Hal"],
            ["Hal"],
        ]);
    });

    it("can be undone for a moment, by the phone which did it", async () => {
        const { ann, bob, hal } = await asked();
        serverTime += 6 * MIN;
        ann.lateClock.resumeLate();
        await settle(ann, bob, hal);
        expect(stands(hal)).toEqual([]);
        expect(hal.lateClock.undoResume()).toBe(false);
        serverTime += 20_000;
        expect(ann.lateClock.undoResume()).toBe(true);
        await settle(ann, bob, hal);
        expect([ann, bob, hal].map(stands)).toEqual([[1], [1], [1]]);
        expect(hal.flags.flags.get()).toEqual([]);
        serverTime += 100_000;
        // As if nobody had tapped, and it can be resumed again
        expect(times(hal)).toEqual([5, 3]);
        expect(hal.lateClock.resumeLate()).toBe(true);
        await settle(hal, bob, ann);
        serverTime += 40_000;
        expect(hal.lateClock.undoResume()).toBe(false);
        expect([ann, bob, hal].map(stands)).toEqual([[], [], []]);
    });

    it("ends with an answer which was sent before the tap", async () => {
        const { ann, bob, hal } = await asked();
        serverTime += 7 * MIN;
        hal.net.online = false;
        await answer(hal, 1);
        serverTime += 3 * MIN;
        ann.lateClock.resumeLate();
        await settle(ann, bob);
        expect(times(ann)).toEqual([5, 5]);
        hal.net.online = true;
        await settle(hal, ann, bob);
        expect([ann, bob, hal].map(times)).toEqual([
            [8, 2],
            [8, 2],
            [8, 2],
        ]);
    });

    it("works the same without a room", async () => {
        vi.spyOn(Date, "now").mockImplementation(() => serverTime);
        const phone = await newPhone();
        phone.polyGeoJSON.set(box());
        phone.role("hider");
        expect(phone.rules.startHiding({ minutes: 1, team: "Hal" })).toBe(true);
        serverTime += MIN;
        const seekFrom = serverTime;
        phone.ledger.writeRecords({
            "q:ask-0.5": {
                key: 0.5,
                type: "photo",
                subject: "photo:tree",
                label: "Photo: tree",
                at: seekFrom,
                minutes: 10,
                cost: 1,
            },
        });
        serverTime += 12 * MIN;
        expect(stands(phone)).toEqual([0.5]);
        expect(phone.lateClock.resumeLate()).toBe(true);
        serverTime += 5 * MIN;
        expect(stands(phone)).toEqual([]);
        expect(times(phone)).toEqual([15, 2]);
        // Over: a clock which was found has nothing to resume
        expect(phone.rules.found()).toBe(true);
        expect(phone.lateClock.undoResume()).toBe(false);
        expect(phone.lateClock.resumeLate()).toBe(false);
    });
});
