// Puts its styles into a document, if there is one when it loads
import "react-toastify";

import * as turf from "@turf/turf";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
    const preview = await import("@/lib/travelPreview");
    const overlays = await import("@/lib/mapOverlays");
    const running = await import("@/components/game/RunningThermometers");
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
        ...preview,
        ...overlays,
        ...running,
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

const KM = { value: 1, unit: "kilometers" as const };
const START = { lat: 49.6, lng: 6.1 };
/** About 1.4 km east. */
const AIM = { lat: 49.6, lng: 6.12 };

/** Ann plans a thermometer; Hal hides. */
async function planned() {
    const ann = await newPhone();
    ann.polyGeoJSON.set(box());
    ann.startRoomLoop();
    const { id, key } = await ann.startRoom("Ann");
    const { questionSchema } = await import("@/maps/schema");
    ann.questions.set([
        questionSchema.parse({
            id: "thermometer",
            key: 3,
            data: {
                latA: START.lat,
                lngA: START.lng,
                latB: AIM.lat,
                lngB: AIM.lng,
                distance: KM,
                answered: false,
            },
        }),
    ]);
    const hal = await newPhone();
    hal.role("hider");
    hal.startRoomLoop();
    await hal.joinRoom(id, key, "Hal");
    await all(ann, hal);
    return { ann, hal };
}

const all = async (...phones: Phone[]) => {
    for (const phone of [...phones, ...phones]) await phone.sync();
};

const under = async () => {
    const phones = await planned();
    expect(phones.ann.travel.startTravel(3)).toBe(true);
    await all(phones.ann, phones.hal);
    return phones;
};

const idsOf = (phone: Phone) =>
    (phone.mapOverlays.get().travel ?? []).map((x) => x.id);

describe("planning a thermometer", () => {
    beforeEach(() => {
        serverTime = 1_700_000_000_000;
        rooms = new Map();
        vi.spyOn(Date, "now").mockImplementation(() => serverTime);
        vi.stubGlobal("document", {
            visibilityState: "visible",
            addEventListener: () => {},
            removeEventListener: () => {},
        });
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("says whether the aim is far enough", async () => {
        const { ann } = await planned();
        const plan = { from: START, distance: KM };
        expect(ann.travel.metersShort(plan, AIM)).toBe(0);
        const near = { lat: 49.6, lng: 6.11 };
        expect(ann.travel.metersShort(plan, near)).toBeGreaterThan(200);
    });

    it("sends the start alone and never tells hiders the aim", async () => {
        const { ann, hal } = await under();
        expect(hal.ledger.travels.get()).toMatchObject([
            { key: 3, from: START, distance: KM },
        ]);
        expect(hal.questions.get()).toEqual([]);
        expect(JSON.stringify(hal.ledger.travels.get())).not.toContain("6.12");
        expect(ann.data(3).endAtStart).toEqual(AIM);
    });

    it("never takes the aim for the end", async () => {
        const { ann } = await under();
        expect(ann.travel.endOfTravel(ann.data(3))).toMatchObject({
            known: false,
            live: false,
        });
        expect(ann.travel.sendEnd(3)).toBe(false);
        expect(ann.stageOf(ann.questions.get()[0])).toBe("draft");
    });

    it("ends where they are, and drops the aim", async () => {
        const { ann, hal } = await under();
        ann.fix(49.61, 6.11);
        expect(ann.travel.endOfTravel(ann.data(3))).toMatchObject({
            lat: 49.61,
            live: true,
        });
        expect(ann.travel.sendEnd(3)).toBe(true);
        await all(ann, hal);
        for (const phone of [ann, hal]) {
            expect(phone.data(3)).toMatchObject({
                latA: 49.6,
                latB: 49.61,
                lngB: 6.11,
            });
            expect(phone.data(3).endAtStart).toBeUndefined();
        }
    });

    it("ends at the pin set by hand", async () => {
        const { ann } = await under();
        ann.fix(49.61, 6.11);
        ann.updateQuestionData(3, { latB: 49.62, lngB: 6.1 });
        expect(ann.travel.sendEnd(3)).toBe(true);
        expect(ann.data(3)).toMatchObject({ latB: 49.62, lngB: 6.1 });
    });

    it("lets hiders reject one that is too short, to travel on", async () => {
        const { ann, hal } = await under();
        const stop = ann.ledger.startLedger();
        // About 720 m of 1 km
        ann.fix(49.6, 6.11);
        expect(ann.travel.sendEnd(3)).toBe(true);
        await all(ann, hal);
        const sent = hal.questions.get()[0];
        expect(hal.travel.shortOfAsked(sent)).toBeGreaterThan(200);
        expect(hal.travel.rejectShort(3)).toBe(true);
        await all(hal, ann);
        await vi.waitFor(() =>
            expect(ann.stageOf(ann.questions.get()[0])).toBe("draft"),
        );
        await all(ann, hal);
        expect(ann.stageOf(ann.questions.get()[0])).toBe("draft");
        expect(ann.ledger.travels.get()).toMatchObject([
            { key: 3, from: START, distance: KM },
        ]);
        expect(hal.travel.rejectShort(3)).toBe(false);
        expect(hal.ledger.asks.get()).toEqual([]);
        // The end follows them again, and a longer one cannot be rejected
        ann.fix(49.6, 6.12);
        serverTime += 5_000;
        expect(ann.travel.endOfTravel(ann.data(3))).toMatchObject({
            lng: 6.12,
            live: true,
        });
        expect(ann.travel.sendEnd(3)).toBe(true);
        await all(ann, hal);
        await all(ann, hal);
        expect(hal.stageOf(hal.questions.get()[0])).toBe("submitted");
        expect(hal.travel.shortOfAsked(hal.questions.get()[0])).toBe(0);
        expect(hal.travel.rejectShort(3)).toBe(false);
        stop?.();
    });

    it("goes back to the plan when the start is cancelled", async () => {
        const { ann } = await under();
        ann.travel.cancelTravel(3);
        expect(ann.data(3)).toMatchObject({ latB: AIM.lat, lngB: AIM.lng });
        expect(ann.data(3).endAtStart).toBeUndefined();
    });

    it("sends no start once a curse has banned it", async () => {
        const { ann, hal } = await planned();
        ann.ledger.writeRecords({ "q:queue": { key: 3 } });
        ann.ledger.writeRecords({
            "q:curse-ban": {
                id: "ban",
                name: "Drained Brain",
                task: "",
                blocks: false,
                at: serverTime - 1000,
                until: null,
                banned: ["thermometer:1kilometers"],
            },
        });
        const { dueHooks } = ann.ledger;
        dueHooks.forEach((hook) => hook(serverTime));
        await all(ann, hal);
        expect(ann.ledger.travels.get()).toEqual([]);
        expect(ann.ledger.queue.get()).toBeNull();
        // Without the curse it goes out
        ann.ledger.writeRecords({
            "q:curse-ban": null,
            "q:queue": { key: 3 },
        });
        dueHooks.forEach((hook) => hook(serverTime));
        expect(ann.ledger.travels.get()).toHaveLength(1);
    });
});

describe("the preview of a thermometer under way", () => {
    beforeEach(() => {
        serverTime = 1_700_000_000_000;
        rooms = new Map();
        vi.spyOn(Date, "now").mockImplementation(() => serverTime);
    });
    afterEach(() => void vi.restoreAllMocks());

    it("shows hiders the way and both sides, without an answer", async () => {
        const { ann, hal } = await under();
        hal.mapGeoJSON.set(box());
        hal.hider.set({
            ...hal.hider.get(),
            station: { id: "x", name: "East", lat: 49.6, lng: 6.13 },
        });
        const stop = hal.startTravelPreview();
        await vi.waitFor(() => expect(idsOf(hal)).toEqual(["3:start"]));
        ann.fix(49.6, 6.108);
        await all(ann, hal);
        await vi.waitFor(
            () =>
                expect(idsOf(hal).sort()).toEqual([
                    "3:colder",
                    "3:now",
                    "3:start",
                    "3:warmer",
                ]),
            { timeout: 20_000 },
        );
        const overlays = hal.mapOverlays.get().travel!;
        expect(overlays.find((x) => x.id === "3:now")).toMatchObject({
            label: expect.stringMatching(/^57\d m of 1 km$/),
        });
        // Nothing to tap
        for (const overlay of overlays) {
            expect(overlay).not.toHaveProperty("popup");
            expect(overlay).not.toHaveProperty("onTap");
        }
        expect(hal.travelNews.get()[3]).toMatchObject({
            who: "Ann",
            side: "warmer",
        });
        // And nothing of it reaches the room
        await all(hal, ann);
        const told = JSON.stringify(ann.room.get()!.state.records);
        expect(told).not.toContain("6.13");
        expect(told).not.toContain('warmer":"');
        stop();
        expect(hal.mapOverlays.get().travel).toBeUndefined();
    });

    it("shows seekers their plan, and faintly where they are", async () => {
        const { ann } = await under();
        ann.fix(49.6, 6.108);
        const stop = ann.startTravelPreview();
        await vi.waitFor(() =>
            expect(idsOf(ann)).toEqual(["3:plan", "3:aim", "3:now"]),
        );
        const [plan, , now] = ann.mapOverlays.get().travel as any[];
        expect(plan.faint).toBeFalsy();
        expect(now.faint).toBe(true);
        stop();
    });

    it("takes who sent the start, else the nearest", async () => {
        const { travellerOf } = await newPhone();
        const seeker = (clientId: string, lng: number, age = 0) => ({
            clientId,
            name: clientId,
            role: "seeker" as const,
            seenAt: serverTime,
            isMe: false,
            location: { lat: 49.6, lng, accuracy: 5, at: serverTime - age },
        });
        const travel = { key: 3, from: START, distance: KM, at: 0 };
        const list = [seeker("far", 6.2), seeker("near", 6.101)];
        const pick = (by?: string, from = list) =>
            travellerOf(travel, by, from, serverTime)?.clientId;
        expect(pick("far")).toBe("far");
        expect(pick()).toBe("near");
        expect(pick("far", [seeker("far", 6.2, 600_000)])).toBeUndefined();
    });
});
