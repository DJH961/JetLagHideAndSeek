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
