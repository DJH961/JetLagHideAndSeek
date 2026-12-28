import { beforeEach, expect, it, vi } from "vitest";

import type { SyncRequest } from "@/lib/share/types";

// eslint-disable-next-line import-alias/import-alias -- the worker has no alias
import { applyChanges, type StoredEntry } from "../worker/src/logic";

vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

// Each simulated phone has its own storage
vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return {
        persistentAtom: (name: string, initial: unknown, options: any = {}) => {
            const disk: Map<string, string> = (globalThis as any).disk;
            const encode = options.encode ?? ((x: string) => x);
            const store = atom(initial);
            store.listen((value) => void disk.set(name, encode(value)));
            return store;
        },
    };
});

const START = 1_000_000_000;
const server = {
    rev: 0,
    stored: new Map<string, StoredEntry>(),
    names: new Map<string, string>(),
};

const serve = (request: SyncRequest) => {
    const result = applyChanges(
        [...server.stored.values()],
        server.rev,
        request,
        Date.now(),
    )!;
    server.rev = result.rev;
    for (const e of result.write) server.stored.set(e.key, e);
    server.names.set(request.clientId, request.name);
    return {
        now: Date.now(),
        rev: server.rev,
        changes: result.changes,
        clients: [...server.names].map(([clientId, name]) => ({
            clientId,
            name,
            seenAt: Date.now(),
        })),
    };
};

const newPhone = async (enabled: boolean) => {
    vi.resetModules();
    const disk = new Map<string, string>();
    (globalThis as any).disk = disk;
    const session = await import("@/lib/share/roomSession");
    const { players } = await import("@/lib/share/gameRoom");
    const crypto = await import("@/lib/share/crypto");
    const { hider } = await import("@/lib/hider");
    const control = await import("@/lib/hiderController");
    const ledger = await import("@/lib/game/ledger");
    const asking = await import("@/lib/game/requests");
    session.setRoomDeps({
        api: {
            createRoom: async () => ({
                id: "room",
                key: await crypto.exportKey(await crypto.generateKey()),
            }),
            syncRoom: async (_id, request) => serve(request),
        },
        now: () => Date.now(),
        setTimeout: () => 0,
        clearTimeout: () => {},
        isVisible: () => true,
        onVisibilityChange: () => () => {},
        onOnline: () => () => {},
    });
    hider.set({ ...hider.get(), enabled });
    session.startRoomLoop();
    return {
        ...session,
        ...control,
        hider,
        players,
        ledger,
        asking,
        disk,
        sync: async () => {
            vi.setSystemTime(Date.now() + 6000);
            await session.syncNow();
        },
    };
};
type Phone = Awaited<ReturnType<typeof newPhone>>;
const all = async (...phones: Phone[]) => {
    for (const phone of phones) await phone.sync();
};

const old = { id: "node/111", name: "Oldtown", lat: 49.6111, lng: 6.1222 };
const other = { id: "node/222", name: "Newtown", lat: 49.6333, lng: 6.1444 };
const third = { ...other, id: "node/333" };

beforeEach(() => {
    vi.useFakeTimers({ now: START, toFake: ["Date"] });
    server.rev = 0;
    server.stored.clear();
    server.names.clear();
    vi.stubGlobal("fetch", () => {
        throw new Error("No network in tests");
    });
});

const game = async () => {
    const ann = await newPhone(false);
    const { id, key } = await ann.startRoom("Ann");
    const hal = await newPhone(true);
    await hal.joinRoom(id, key, "Hal");
    const ida = await newPhone(true);
    await ida.joinRoom(id, key, "Ida");
    hal.setStation(old);
    ida.setStation(old);
    ann.ledger.writeRecords({
        "q:game": {
            size: "small",
            hidingFrom: Date.now() - 3_600_000,
            hidingMinutes: 30,
            plannedMinutes: 30,
            seekFrom: null,
            foundAt: null,
            pauses: [],
            team: "",
            hiders: [],
        },
    });
    await all(ann, hal, ida);
    return { ann, hal, ida };
};
const request = (phone: Phone) =>
    phone.ledger.requests
        .get()
        .filter((r) => r.type === "zone")
        .at(-1)!;

it("changes the zone once for each agreement, on every hider's phone", async () => {
    const { ann, hal, ida } = await game();
    expect(hal.zoneState.get()).toBe("locked");
    expect(hal.setStation(other)).toBe(false);

    hal.asking.requestZone();
    expect(hal.zoneState.get()).toBe("asked");
    expect(hal.setStation(other)).toBe(false);
    await all(hal, ann);
    ann.asking.agreeRequest(request(ann).id);
    await all(ann, hal, ida);

    expect(hal.zoneState.get()).toBe("agreed");
    // The same one again uses nothing up
    expect(hal.setStation({ ...old })).toBe(true);
    expect(hal.setStation(other)).toBe(true);
    expect(hal.setStation(third)).toBe(false);
    expect(ida.setStation(other)).toBe(true);
    expect(ida.setStation(third)).toBe(false);
    hal.setHiderEnabled(false);
    hal.setHiderEnabled(true);
    expect(hal.setStation(third)).toBe(false);

    // A new round frees it
    ann.startNewRound();
    await all(ann, hal);
    expect(hal.hider.get().station).toBeNull();
    expect(hal.hider.get().usedZoneRequests).toBeUndefined();
    expect(hal.setStation(third)).toBe(true);
    expect(hal.setStation(old)).toBe(true);
}, 30_000);

it("stays fixed when declined or withdrawn", async () => {
    const { ann, hal } = await game();
    hal.asking.requestZone();
    await all(hal, ann);
    ann.asking.declineRequest(request(ann).id);
    await all(ann, hal);
    expect(hal.zoneState.get()).toBe("declined");
    expect(hal.setStation(other)).toBe(false);

    vi.setSystemTime(Date.now() + 1000);
    hal.asking.requestZone();
    expect(hal.zoneState.get()).toBe("asked");
    hal.asking.withdrawRequest(hal.openZoneRequest()!.id);
    expect(hal.zoneState.get()).toBe("declined");
    await all(hal, ann);
    expect(ann.ledger.requests.get()).toHaveLength(1);
}, 30_000);

it("tells the seekers nothing about where", async () => {
    const { ann, hal } = await game();
    const keysBefore = new Set(Object.keys(ann.room.get()!.state.records));
    const everything = () =>
        JSON.stringify([
            ann.room.get(),
            ann.players.get(),
            ann.ledger.records.get(),
            [...ann.disk],
        ]);
    hal.setSpot(49.6155, 6.1266);
    hal.asking.requestZone();
    await all(hal, ann);
    ann.asking.agreeRequest(request(ann).id);
    await all(ann, hal);
    hal.setStation(other);
    hal.setSpot(49.6377, 6.1488);
    await all(hal, ann, hal, ann);

    const seen = everything();
    for (const secret of [
        "node/111",
        "node/222",
        "Oldtown",
        "Newtown",
        "49.61",
        "6.12",
        "49.63",
        "6.14",
        "usedZoneRequests",
    ]) {
        expect(seen).not.toContain(secret);
    }
    // One new record, with nothing in it but that it was asked and agreed
    const added = Object.entries(ann.room.get()!.state.records).filter(
        ([key]) => !keysBefore.has(key),
    );
    expect(added).toHaveLength(1);
    expect(Object.keys(added[0][1].value as object).sort()).toEqual([
        "at",
        "by",
        "id",
        "label",
        "name",
        "state",
        "type",
    ]);
}, 30_000);

/** Metres north of a place. */
const north = ({ lat, lng }: { lat: number; lng: number }, metres: number) =>
    [lat + metres / 111_195, lng] as const;
const at = ([lat, lng]: readonly [number, number]) => ({ lat, lng });
const inEndgame = async () => {
    const phones = await game();
    phones.hal.setSpot(old.lat, old.lng);
    phones.hal.startEndgame();
    return phones;
};

it("fixes the spot in the endgame until the seekers agree or it ends", async () => {
    const { ann, hal } = await game();
    expect(hal.setSpot(...north(old, 200))).toBe(true);
    expect(hal.setSpot(old.lat, old.lng)).toBe(true);
    expect(hal.spotState.get()).toBe("free");
    hal.startEndgame();
    expect(hal.spotState.get()).toBe("locked");
    expect(hal.setSpot(...north(old, 100))).toBe(false);
    // Small corrections are fine, but never add up
    expect(hal.setSpot(...north(old, 25))).toBe(true);
    expect(hal.setSpot(...north(old, 50))).toBe(false);

    hal.asking.requestZone();
    expect(hal.spotState.get()).toBe("asked");
    await all(hal, ann);
    ann.asking.agreeRequest(request(ann).id);
    await all(ann, hal);
    expect(hal.spotState.get()).toBe("agreed");
    expect(hal.setSpot(...north(old, 100))).toBe(true);
    // Used up, for the zone too
    expect(hal.setSpot(old.lat, old.lng)).toBe(false);
    expect(hal.setStation(other)).toBe(false);

    hal.stopEndgame();
    expect(hal.setSpot(old.lat, old.lng)).toBe(true);
}, 30_000);

it("has an old spot confirmed before it is fixed", async () => {
    const { hal } = await game();
    hal.setSpot(old.lat, old.lng);
    vi.setSystemTime(Date.now() + 20 * 60_000);
    hal.startEndgame();
    expect(hal.hider.get().spotFixed).toBeUndefined();
    expect(hal.setSpot(...north(old, 300))).toBe(true);
    expect(hal.setSpot(old.lat, old.lng)).toBe(false);
}, 30_000);

it("asks the same for a spot as for a zone, telling nothing of the endgame", async () => {
    const shape = async (endgame: boolean) => {
        server.rev = 0;
        server.stored.clear();
        server.names.clear();
        const { ann, hal } = await game();
        hal.setSpot(old.lat, old.lng);
        if (endgame) hal.startEndgame();
        const before = new Set(Object.keys(ann.room.get()!.state.records));
        hal.takeFix(at(north(old, 200)), 5);
        hal.takeFix(at(north(old, 200)), 5);
        hal.asking.requestZone();
        await all(hal, ann);
        const added = Object.entries(ann.room.get()!.state.records).filter(
            ([key]) => !before.has(key),
        );
        return added.map(([, x]) => ({
            ...(x.value as object),
            id: "",
            at: 0,
        }));
    };
    const zone = await shape(false);
    expect(zone).toHaveLength(1);
    expect(await shape(true)).toEqual(zone);
}, 60_000);

it("lifts both blocks once with the Move card, and tells the seekers", async () => {
    const { ann, hal, ida } = await inEndgame();
    ida.setSpot(old.lat, old.lng);
    ida.startEndgame();
    hal.asking.playMove();
    await all(hal, ann, ida);
    expect(request(ann)).toMatchObject({ state: "agreed", card: "move" });
    expect(hal.zoneState.get()).toBe("agreed");
    expect(hal.spotState.get()).toBe("agreed");
    // One phone moves on to another zone, the other only to another spot
    expect(hal.setStation(other)).toBe(true);
    expect(hal.setSpot(other.lat, other.lng)).toBe(true);
    expect(hal.setStation(third)).toBe(false);
    expect(ida.setSpot(...north(old, 100))).toBe(true);
    expect(ida.setSpot(...north(old, 200))).toBe(false);
}, 30_000);

it("lets an Untethered Spirit move in the zone, but not change it", async () => {
    const { hal } = await inEndgame();
    const curse = {
        id: "a",
        card: "untethered-spirit",
        name: "Untethered Spirit",
        task: "",
        at: Date.now(),
        until: null,
        blocks: false,
    };
    hal.ledger.writeRecords({ "q:curse-a": curse });
    expect(hal.setSpot(...north(old, 100))).toBe(true);
    expect(hal.setSpot(...north(old, 200))).toBe(true);
    expect(hal.setStation(other)).toBe(false);
    hal.ledger.writeRecords({
        "q:curse-a": { ...curse, liftedAt: Date.now() },
    });
    // Fixed where the hider is now
    expect(hal.setSpot(...north(old, 200))).toBe(true);
    expect(hal.setSpot(old.lat, old.lng)).toBe(false);
}, 30_000);

it("warns once when GPS leaves the spot, and keeps the spot", async () => {
    const { hal } = await inEndgame();
    hal.followGps.set(true);
    const spot = hal.hider.get().spot!;
    const fix = (metres: number, accuracy = 5) =>
        hal.takeFix(at(north(old, metres)), accuracy);
    fix(25);
    fix(80, 60);
    fix(80, 60);
    // A single jump
    fix(90);
    fix(10);
    expect(hal.awayFromSpot.get()).toBe(0);
    fix(80);
    fix(90);
    expect(hal.awayFromSpot.get()).toBe(90);
    fix(120);
    expect(hal.leftSpot.get()).toBe(1);
    expect(hal.hider.get().spot).toMatchObject({
        lat: spot.lat,
        lng: spot.lng,
    });
    fix(5);
    expect(hal.awayFromSpot.get()).toBe(0);
    fix(80);
    fix(80);
    expect(hal.leftSpot.get()).toBe(2);
}, 30_000);
