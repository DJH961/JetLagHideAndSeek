import { beforeEach, describe, expect, it, vi } from "vitest";

import {
    firstCrop,
    MAX_PICTURE,
    moveCrop,
    smallEnough,
    zoomCrop,
} from "@/lib/pictureCrop";
import { initialsOf, looksOf, parseLook } from "@/lib/portraits";
import type { SyncRequest } from "@/lib/share/types";

// eslint-disable-next-line import-alias/import-alias -- the worker has no alias
import { applyChanges, type StoredEntry } from "../worker/src/logic";

// Each simulated phone has its own storage.
vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return {
        persistentAtom: (name: string, initial: unknown, options: any = {}) => {
            const disk: Map<string, string> = ((globalThis as any).disk ??=
                new Map());
            const saved = disk.get(name);
            const decode = options.decode ?? ((x: string) => x);
            const encode = options.encode ?? ((x: string) => x);
            const store = atom(saved === undefined ? initial : decode(saved));
            store.listen((value) => void disk.set(name, encode(value)));
            return store;
        },
    };
});

let time = 0;
let rooms: Map<string, { rev: number; stored: Map<string, StoredEntry> }>;

async function newPhone() {
    vi.resetModules();
    (globalThis as any).disk = new Map<string, string>();
    const session = await import("@/lib/share/roomSession");
    const api = await import("@/lib/share/api");
    const portraits = await import("@/lib/portraits");
    const { exportKey, generateKey } = await import("@/lib/share/crypto");
    const net = { online: true };
    session.setRoomDeps({
        api: {
            createRoom: async () => {
                const id = `room${rooms.size}`;
                rooms.set(id, { rev: 0, stored: new Map() });
                return { id, key: await exportKey(await generateKey()) };
            },
            syncRoom: async (id: string, req: SyncRequest) => {
                if (!net.online) throw new api.ShareError("offline");
                const room = rooms.get(id)!;
                const { rev, write, changes } = applyChanges(
                    [...room.stored.values()],
                    room.rev,
                    req,
                    time,
                )!;
                room.rev = rev;
                for (const e of write) room.stored.set(e.key, e);
                return { now: time, rev, changes, clients: [] };
            },
        },
        now: () => time,
        setTimeout: () => 0,
        clearTimeout: () => {},
        isVisible: () => true,
        onVisibilityChange: () => () => {},
        onOnline: () => () => {},
    });
    session.startRoomLoop();
    portraits.startLooks();
    const wait = () => new Promise((done) => setTimeout(done, 0));
    return {
        ...session,
        ...portraits,
        net,
        look: (name: string) => portraits.looks.get()[name],
        join: async (id: string, key: string, name: string) => {
            await session.joinRoom(id, key, name);
            await wait();
        },
        sync: async () => {
            time += 1000;
            await session.syncNow();
            await wait();
        },
    };
}

const url = (text: string) => `data:image/jpeg;base64,${btoa(text)}`;

beforeEach(() => {
    time = 1_800_000_000_000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(time);
    rooms = new Map();
});

async function pair() {
    const ann = await newPhone();
    const { id, key } = await ann.startRoom("Ann");
    const ben = await newPhone();
    await ben.join(id, key, "Ben");
    const both = async () => {
        await ann.sync();
        await ben.sync();
        await ann.sync();
    };
    return { ann, ben, id, key, both };
}

describe("pictures in a room", () => {
    it("reach the others, encrypted and without a name in the key", async () => {
        const { ann, ben, id, both } = await pair();
        ann.setLook("Ann", { picture: url("ann"), color: "teal" });
        await both();
        expect(ben.look("Ann")).toEqual({
            picture: url("ann"),
            color: "teal",
        });
        const sent = JSON.stringify([...rooms.get(id)!.stored.values()]);
        expect(sent).toContain("q:look-");
        expect(sent).not.toContain("Ann");
    });

    it("can be added, changed and removed by everybody", async () => {
        const { ann, ben, both } = await pair();
        // Cleo has no phone here
        ben.setLook("Ann", { picture: url("from Ben") });
        ben.setLook("Cleo", { picture: url("cleo") });
        await both();
        expect(ann.look("Ann").picture).toBe(url("from Ben"));
        expect(ann.look("Cleo").picture).toBe(url("cleo"));
        time += 1000;
        vi.setSystemTime(time);
        ann.setLook("Ann", { picture: null });
        await both();
        expect(ben.look("Ann").picture).toBeUndefined();
    });

    it("the newest wins when two change one at the same time", async () => {
        const { ann, ben, both } = await pair();
        ben.net.online = false;
        ann.setLook("Cleo", { picture: url("first") });
        vi.setSystemTime(time + 500);
        ben.setLook("Cleo", { picture: url("second") });
        await ann.sync();
        ben.net.online = true;
        await both();
        await both();
        expect(ann.look("Cleo").picture).toBe(url("second"));
        expect(ben.look("Cleo").picture).toBe(url("second"));
    });

    it("stay with a new round, also one of an older version", async () => {
        const { ann, ben, id, both } = await pair();
        ann.setLook("Ann", { picture: url("ann") });
        await both();
        ben.startNewRound();
        await both();
        expect(ann.look("Ann").picture).toBe(url("ann"));

        // An older version deletes what it does not know
        const store = rooms.get(id)!;
        for (const e of store.stored.values()) {
            if (!e.key.startsWith("q:look-")) continue;
            const rev = ++store.rev;
            store.stored.set(e.key, {
                ...e,
                blob: null,
                updatedAt: time + 1,
                clientId: "old",
                rev,
            });
        }
        await both();
        await both();
        expect(ben.look("Ann").picture).toBe(url("ann"));
        expect(ann.look("Ann").picture).toBe(url("ann"));
    });

    it("come along to the next room, but replace no newer one", async () => {
        const { ann, ben, both } = await pair();
        ann.setLook("Ann", { picture: url("old") });
        ann.setLook("Ben", { picture: url("ben") });
        await both();
        ann.leaveRoom();
        expect(ann.look("Ann").picture).toBe(url("old"));

        const cy = await newPhone();
        const next = await cy.startRoom("Cy");
        await ann.join(next.id, next.key, "Ann");
        await ann.sync();
        await cy.sync();
        expect(cy.look("Ann").picture).toBe(url("old"));
        // Only one's own
        expect(cy.look("Ben")).toBeUndefined();

        vi.setSystemTime(time + 60_000);
        cy.setLook("Ben", { picture: url("newer") });
        await cy.sync();
        ben.leaveRoom();
        await ben.join(next.id, next.key, "Ben");
        await ben.sync();
        await cy.sync();
        expect(cy.look("Ben").picture).toBe(url("newer"));
        expect(ben.look("Ben").picture).toBe(url("newer"));
    });
});

describe("looks", () => {
    it("drop what is no picture", () => {
        expect(parseLook({ name: "Ann", at: 1, picture: "https://x" })).toEqual(
            { name: "Ann", at: 1 },
        );
        expect(parseLook({ name: "", at: 1 })).toBeNull();
        expect(parseLook(null)).toBeNull();
    });

    it("never give two players the same colour while there are others", () => {
        const names = ["Ann", "Nan", "Ben", "Cleo", "Hal"];
        const all = looksOf(names, {
            Ben: { name: "Ben", color: "red", at: 1 },
        });
        expect(all.Ben.color).toBe("red");
        expect(new Set(Object.values(all).map((l) => l.color)).size).toBe(5);
        expect(looksOf([...names].reverse(), { Ben: all.Ben as any })).toEqual(
            all,
        );
    });
});

describe("letters", () => {
    it("are as many as tell the players apart", () => {
        expect(initialsOf(["Nazan", "Ansh", "Amin"])).toEqual({
            Nazan: "N",
            Ansh: "AN",
            Amin: "AM",
        });
        expect(initialsOf(["Marta", "Marco", "Mia"])).toEqual({
            Marta: "MAT",
            Marco: "MAC",
            Mia: "MI",
        });
    });

    it("take the surname, or a number at last", () => {
        expect(initialsOf(["Anna Berg", "Anna Cole"])).toEqual({
            "Anna Berg": "AB",
            "Anna Cole": "AC",
        });
        expect(initialsOf(["Ann", "Anna"])).toEqual({
            Ann: "ANN",
            Anna: "ANA",
        });
        const many = initialsOf(["ann", "Ann", "ANN", ""]);
        expect(new Set(Object.values(many)).size).toBe(4);
    });
});

describe("fitting a photo", () => {
    const size = { width: 400, height: 800 };

    it("never leaves the photo", () => {
        const first = firstCrop(size);
        expect(first.side).toBe(400);
        const moved = moveCrop(size, first, { dx: 5, dy: -9 });
        expect(moved).toEqual({ x: 0, y: 400, side: 400 });
        expect(zoomCrop(size, moved, 0.1).side).toBe(400);
        expect(zoomCrop(size, moved, 100).side).toBeGreaterThan(60);
    });

    it("keeps the point between the fingers", () => {
        const crop = { x: 0, y: 200, side: 400 };
        const at = { x: 0.25, y: 0.75 };
        const next = zoomCrop(size, crop, 2, at);
        expect(next.side).toBe(200);
        expect(next.x + at.x * next.side).toBe(100);
        expect(next.y + at.y * next.side).toBe(500);
    });

    it("makes the picture small enough", () => {
        const encode = (side: number, quality: number) =>
            "x".repeat(Math.round(side * side * quality));
        const url = smallEnough(encode);
        expect(url.length).toBeLessThanOrEqual(MAX_PICTURE);
        expect(url.length).toBeGreaterThan(MAX_PICTURE / 2);
        expect(() => smallEnough(() => "x".repeat(99_999))).toThrow();
    });
});
