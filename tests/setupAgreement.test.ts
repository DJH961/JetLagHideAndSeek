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
    const { questionSchema } = await import("@/maps/schema");
    const proposing = await import("@/lib/game/proposals");
    const changing = await import("@/lib/game/setupChange");
    const edition = await import("@/lib/edition");
    const saving = await import("@/lib/game/ruleSets");
    const asked = await import("@/lib/game/askedFilter");
    const { serviceFilter } = await import("@/maps/service");
    const manual = await import("@/lib/share/manualAnswers");
    const alone = await import("@/lib/share/continueAlone");
    const numbering = await import("@/lib/numbering");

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
        asking,
        proposing,
        changing,
        saving,
        ...edition,
        filtering: { ...asked, filter: () => serviceFilter.get() },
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

const clockOn = (phone: Phone) =>
    phone.publishRecords({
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

/** A running game with one answered question. */
async function running() {
    const phones = await game();
    const { ann, bob, hal } = phones;
    ann.submitQuestion(1);
    clockOn(ann);
    await all(ann, hal);
    hal.updateQuestionData(1, { within: false, answered: true });
    await all(hal, ann, bob);
    expect(ann.ledger.isLocked.get()).toBe(true);
    expect(hal.ledger.isLocked.get()).toBe(true);
    return phones;
}

const addPhoto = (phone: Phone, name: string) => {
    const photos = phone.ledger.houseRules.get().photos;
    phone.proposing.proposePhotos({
        ...photos,
        custom: [...(photos?.custom ?? []), { id: `own-${name}`, name }],
    });
};
const ownNames = (phone: Phone) =>
    (phone.ledger.houseRules.get().photos?.custom ?? [])
        .map((p) => p.name)
        .sort();
const open = (phone: Phone) =>
    phone.ledger.requests.get().filter((r) => r.state === "open");
const agreeAll = (phone: Phone, by: "seekers" | "hiders") => {
    for (const r of open(phone).filter((r) => r.by === by)) {
        phone.asking.agreeRequest(r.id);
    }
};
/** Ids are by the time, so the second to ask syncs its clock first. */
const later = (phone: Phone) => phone.sync();

const other = () =>
    turf.featureCollection([
        turf.bboxPolygon([6.05, 49.55, 6.2, 49.65]),
    ]) as any;
const areaOf = (polygon: any) => ({
    area: { location: null, additionalLocations: [], polygon },
});

describe("set-up changes during a game", () => {
    it("adds a photo question only once the other side agrees", async () => {
        const { ann, bob, hal } = await running();
        addPhoto(ann, "Bench");
        await all(ann, bob, hal);
        // Not asked for yet
        expect(open(hal)).toEqual([]);
        expect(ownNames(ann)).toEqual([]);
        ann.proposing.askProposals();
        expect(ann.proposing.proposals.get()).toEqual({});
        await all(ann, bob, hal);
        expect(open(hal)[0].label).toBe("Photo questions: add “Bench”");
        for (const phone of [ann, bob, hal])
            expect(ownNames(phone)).toEqual([]);
        agreeAll(hal, "seekers");
        await all(hal, ann, bob);
        for (const phone of [ann, bob, hal]) {
            expect(ownNames(phone)).toEqual(["Bench"]);
        }
    }, 30_000);

    it("changes nothing when declined", async () => {
        const { ann, hal } = await running();
        addPhoto(hal, "Bench");
        hal.proposing.askProposals();
        await all(hal, ann);
        ann.asking.declineRequest(open(ann)[0].id);
        await all(ann, hal);
        expect(ownNames(ann)).toEqual([]);
        expect(ownNames(hal)).toEqual([]);
        expect(hal.ledger.requests.get()[0].state).toBe("declined");
    }, 30_000);

    it("keeps two photo changes from both sides", async () => {
        const { ann, bob, hal } = await running();
        addPhoto(ann, "Bench");
        ann.proposing.askProposals();
        await later(hal);
        hal.proposing.proposePhotos({
            custom: [{ id: "own-Fountain", name: "Fountain" }],
            picked: { "own-x": false },
        });
        hal.proposing.askProposals();
        await all(ann, hal, ann, bob);
        agreeAll(hal, "seekers");
        await all(hal, ann);
        agreeAll(ann, "hiders");
        await all(ann, hal, bob);
        for (const phone of [ann, bob, hal]) {
            expect(ownNames(phone)).toEqual(["Bench", "Fountain"]);
            expect(phone.ledger.houseRules.get().photos?.picked).toEqual({
                "own-x": false,
            });
        }
    }, 30_000);

    it("uses saved rules only once the other side agrees", async () => {
        const { ann, bob, hal } = await running();
        ann.saving.saveRuleSet("Rulebook");
        const set = ann.saving.ruleSets.get()[0];
        const ours = {
            ...set,
            name: "Ours",
            size: "small" as const,
            radius: { value: 300, unit: "meters" as const },
            rules: { veto: "again" as const, minutes: 8, undoSeconds: 15 },
        };
        expect(ann.saving.applyRuleSet(ours)).toBe("asked");
        await all(ann, bob, hal);
        expect(hal.ledger.houseRules.get().veto).toBe("block");
        expect(open(hal)[0].label).toContain("Rules “Ours”: ");
        expect(open(hal)[0].label).toContain("Undo time is now 15 s");
        agreeAll(hal, "seekers");
        await all(hal, ann, bob);
        for (const phone of [ann, bob, hal]) {
            expect(phone.ledger.houseRules.get()).toMatchObject({
                veto: "again",
                minutes: 8,
                undoSeconds: 15,
            });
            expect(phone.ledger.sizeNow.get()).toBe("small");
            expect(phone.hidingRadius.get()).toBe(300);
        }
        // And back, where absent stands for "as in the rulebook"
        expect(hal.saving.applyRuleSet(set)).toBe("asked");
        await all(hal, ann);
        agreeAll(ann, "hiders");
        await all(ann, hal, bob);
        for (const phone of [ann, bob, hal]) {
            expect(phone.ledger.houseRules.get().veto).toBe("block");
            expect(phone.ledger.houseRules.get().minutes).toBeFalsy();
            expect(phone.saving.ruleSetChanges(set)).toEqual([]);
        }
    }, 30_000);

    it("changes to Expert and back only by agreement", async () => {
        const { ann, bob, hal } = await running();
        ann.saving.saveRuleSet("Before");
        const before = ann.saving.ruleSets.get()[0];
        const { presetOf } = await import("@/lib/game/ruleChoices");
        const now = (phone: Phone) =>
            presetOf(phone.ledger.houseRules.get(), phone.ledger.sizeNow.get());
        expect(ann.saving.applyPreset("expert")).toBe("asked");
        await all(ann, bob, hal);
        expect(now(hal)).toBe("standard");
        expect(open(hal)[0].label).toBe("Rules: Expert");
        agreeAll(hal, "seekers");
        await all(hal, ann, bob);
        for (const phone of [ann, bob, hal]) expect(now(phone)).toBe("expert");
        expect(hal.saving.applyPreset("standard")).toBe("asked");
        await all(hal, ann);
        agreeAll(ann, "hiders");
        await all(ann, hal, bob);
        for (const phone of [ann, bob, hal]) {
            expect(now(phone)).toBe("standard");
            expect(phone.saving.ruleSetChanges(before)).toEqual([]);
        }
    }, 30_000);

    it("keeps both kinds of distances", async () => {
        const { ann, hal } = await running();
        const ask = (phone: Phone, kind: string) =>
            phone.asking.requestSetup(
                {
                    records: {
                        distances: { [kind]: [{ value: 1, unit: "miles" }] },
                    },
                },
                kind,
            );
        ask(ann, "radius");
        await later(hal);
        ask(hal, "thermometer");
        await all(ann, hal, ann);
        agreeAll(hal, "seekers");
        await all(hal, ann);
        agreeAll(ann, "hiders");
        await all(ann, hal);
        expect(Object.keys(hal.ledger.houseRules.get().distances!)).toEqual([
            "radius",
            "thermometer",
        ]);
    }, 30_000);

    it.each(["hider", "seeker"])(
        "changes the area when the %s agrees, keeping the game",
        async (agreeing) => {
            const { ann, bob, hal } = await running();
            const [asker, agreer] =
                agreeing === "hider" ? [ann, hal] : [hal, ann];
            const before = asker.polyGeoJSON.get();
            const clock = ann.ledger.gameClock.get();
            asker.proposing.propose("area", "Game area: smaller", {
                area: areaOf(other()),
            });
            asker.proposing.askProposals();
            await all(asker, agreer, bob);
            expect(asker.polyGeoJSON.get()).toEqual(before);
            expect(agreer.polyGeoJSON.get()).toEqual(before);
            agreer.asking.agreeRequest(open(agreer)[0].id);
            await all(agreer, asker, bob);
            for (const phone of [ann, bob, hal]) {
                expect(phone.polyGeoJSON.get()?.features).toEqual(
                    other().features,
                );
                expect(phone.data(1)).toMatchObject({
                    answered: true,
                    within: false,
                });
                expect(phone.ledger.gameClock.get()).toEqual(clock);
            }
            expect(ann.keys()).toEqual([1, 2]);
        },
        30_000,
    );

    it("ignores what is malformed", async () => {
        const { ann } = await running();
        const before = ann.polyGeoJSON.get();
        const radius = ann.hidingRadius.get();
        ann.changing.applySetup({
            area: { area: { polygon: { features: [] } }, stations: "x" },
            records: { radius: { value: "far" }, photos: 5, deck: null },
        });
        expect(ann.polyGeoJSON.get()).toEqual(before);
        expect(ann.hidingRadius.get()).toBe(radius);
        expect(ann.ledger.houseRules.get().photos).toEqual(undefined);
    }, 30_000);

    it("changes size, radius, cards and own stations together", async () => {
        const { ann, bob, hal } = await running();
        ann.proposing.propose("size", "Game size", {
            records: { size: "large" },
        });
        ann.proposing.propose("radius", "Hiding radius", {
            records: { radius: { value: 400, unit: "meters" } },
        });
        ann.proposing.propose("deck", "Curse cards", {
            records: { deck: { upsert: [{ number: "1", name: "Zoo" }] } },
        });
        ann.proposing.propose("stationSettings", "Add station", {
            records: {
                stationSettings: {
                    add: [{ id: "added-1", name: "Halt", lat: 49.6, lng: 6.1 }],
                },
            },
        });
        const radius = hal.hidingRadius.get();
        ann.proposing.askProposals();
        await all(ann, hal);
        expect(hal.hidingRadius.get()).toBe(radius);
        expect(open(hal)).toHaveLength(1);
        agreeAll(hal, "seekers");
        await all(hal, ann, bob);
        for (const phone of [ann, bob, hal]) {
            expect(phone.hidingRadius.get()).toBe(400);
            expect(phone.hidingRadiusUnits.get()).toBe("meters");
            expect(phone.ledger.sizeNow.get()).toBe("large");
            expect(phone.ledger.curseDeck.get()?.cards).toHaveLength(1);
            expect(phone.customStations.get()).toHaveLength(1);
            expect(phone.data(1)).toMatchObject({ answered: true });
        }
    }, 30_000);

    it("changes at once before a game", async () => {
        const { ann, bob, hal } = await game();
        addPhoto(ann, "Bench");
        ann.proposing.propose("area", "Area", { area: areaOf(other()) });
        expect(ann.proposing.proposals.get()).toEqual({});
        await all(ann, bob, hal);
        expect(ownNames(hal)).toEqual(["Bench"]);
        expect(hal.polyGeoJSON.get()?.features).toEqual(other().features);
        expect(hal.ledger.requests.get()).toEqual([]);
    }, 30_000);
});

describe("the timetable switches during a game", () => {
    it.each([
        ["agreed", true],
        ["declined", false],
    ])(
        "move only when %s",
        async (_, agreed) => {
            const { ann, hal } = await running();
            ann.filtering.askStationsAndFilter({ off: ["node/1"] }, "School", {
                kind: "filter",
                on: { school: true },
            });
            expect(ann.filtering.filter().on.school).toBe(false);
            await all(ann, hal);
            const { id } = open(hal)[0];
            if (agreed) hal.asking.agreeRequest(id);
            else hal.asking.declineRequest(id);
            await all(hal, ann);
            expect(ann.filtering.filter().on.school).toBe(agreed);
            expect(ann.filtering.askedFilters.get()).toEqual([]);
        },
        30_000,
    );
});

describe("station settings during a game", () => {
    it.each([
        ["agreed", true],
        ["declined", false],
    ])(
        "when %s",
        async (_, agreed) => {
            const { ann, bob, hal } = await running();
            const before = ann.displayHidingZonesOptions.get();
            const types = [...before, "[highway=bus_stop]"];
            ann.proposing.proposeStations({ zoneOptions: types });
            ann.proposing.proposeStations({ useCustomStations: true });
            ann.proposing.askProposals();
            await all(ann, hal, bob);
            for (const phone of [ann, bob, hal]) {
                expect(phone.displayHidingZonesOptions.get()).toEqual(before);
                expect(phone.useCustomStations.get()).toBe(false);
            }
            const { id } = open(hal)[0];
            if (agreed) hal.asking.agreeRequest(id);
            else hal.asking.declineRequest(id);
            await all(hal, ann, bob);
            for (const phone of [ann, bob, hal]) {
                expect(phone.displayHidingZonesOptions.get()).toEqual(
                    agreed ? types : before,
                );
                expect(phone.useCustomStations.get()).toBe(agreed);
                expect(phone.includeDefaultStations.get()).toBe(false);
            }
        },
        30_000,
    );

    it("asks for nothing when switched back", async () => {
        const { ann } = await running();
        const before = ann.displayHidingZonesOptions.get();
        ann.proposing.proposeStations({ zoneOptions: [] });
        ann.proposing.proposeStations({ zoneOptions: before });
        expect(ann.proposing.proposals.get()).toEqual({});
    }, 30_000);
});
