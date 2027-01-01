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
    const draw = await import("@/lib/game/draw");
    const numbering = await import("@/lib/numbering");
    const replaced = await import("@/lib/game/replaced");
    const appearance = await import("@/lib/appearance");
    const rules = await import("@/lib/game/clock");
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
        asking,
        undo,
        draw,
        numbering,
        changeHouseRules: rules.changeHouseRules,
        setAnswerTimes: rules.setAnswerTimes,
        hider,
        gps,
        net,
        timers,
        disk,
        seen,
        replaced,
        appearance,
        entries: () => {
            const gone = replaced.replaced.get();
            return ledger.asks
                .get()
                .map((a) => a.key)
                .filter((k) => !gone.has(k));
        },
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

beforeEach(() => {
    vi.spyOn(Date, "now").mockImplementation(() => serverTime);
});

/** Ann asked question 1, Hal randomized it, and all know. */
async function randomized() {
    const phones = await game();
    const { ann, bob, hal } = phones;
    ann.submitQuestion(1);
    await all(ann, hal);
    hal.ledger.reply(1, "randomize");
    await all(hal, ann, bob);
    return phones;
}

const drawOn = (phone: Phone) => phone.draw.draws.get().get(1)!;

/** A seed with which the wanted option is drawn. */
const seedFor = async (index: number, count: number) => {
    const { pickIndex } = await import("@/lib/game/drawPick");
    if (index < 0) throw new Error("Not among the options");
    let seed = 0;
    while (pickIndex(seed, count) !== index) seed++;
    return seed;
};

const setSeed = async (hal: Phone, subject: string) => {
    hal.draw.makeDraw(1, "imperial");
    const options = drawOn(hal).options.map((x) => x.subject);
    const seed = await seedFor(options.indexOf(subject), options.length);
    const [name] = Object.keys(hal.ledger.records.get()).filter((x) =>
        x.startsWith("q:draw-"),
    );
    hal.ledger.writeRecords({
        [name]: null,
        "q:reply-1": { ...hal.ledger.replyOf(1)!, seed },
    });
};

describe("the reel", () => {
    it.each([1, 2, 25])("stops on the drawn one of %i", async (count) => {
        const { reelRows } = await import("@/lib/game/drawPick");
        for (let winner = 0; winner < count; winner++) {
            const rows = reelRows(count, winner);
            expect(rows[rows.length - 2]).toBe(winner);
            expect(rows.every((x) => x >= 0 && x < count)).toBe(true);
        }
    });

    it("gives every option the same chance", async () => {
        const { pickIndex } = await import("@/lib/game/drawPick");
        const hits = [0, 0, 0, 0, 0, 0, 0];
        for (let seed = 0; seed < 70_000; seed++) hits[pickIndex(seed, 7)]++;
        for (const n of hits) expect(Math.abs(n - 10_000)).toBeLessThan(400);
    });
});

describe("the shared draw", () => {
    it("gives both sides the same result, also two tapping at once", async () => {
        const { ann, bob, hal } = await randomized();
        ann.draw.makeDraw(1, "metric");
        serverTime += 100;
        bob.draw.makeDraw(1, "metric");
        await all(ann, bob, hal, ann);
        const first = drawOn(ann);
        for (const phone of [bob, hal]) expect(drawOn(phone)).toEqual(first);
        expect(first.options.map((x) => x.subject)).toContain(
            ann.draw.draws.get().get(1)!.options[first.index].subject,
        );
        expect(bob.draw.makeDraw(1, "metric")).toEqual(first);
    });

    it("counts the earlier one if two differ", async () => {
        const { ann, bob, hal } = await randomized();
        ann.draw.makeDraw(1, "metric");
        serverTime += 100;
        bob.draw.makeDraw(1, "imperial");
        await all(ann, bob, hal, ann);
        for (const phone of [bob, hal]) {
            expect(drawOn(phone)).toEqual(drawOn(ann));
        }
        serverTime += 3000;
        ann.draw.askDue();
        bob.draw.askDue();
        await all(ann, bob, hal);
        expect(hal.keys().sort()).toEqual([1, drawOn(ann).key].sort());
    });

    it("can draw the same question, asked at the end of the reel", async () => {
        const { ann, bob, hal } = await randomized();
        await setSeed(hal, "radius:3miles");
        await all(hal, ann, bob);
        ann.draw.makeDraw(1, "imperial");
        const draw = drawOn(ann);
        expect(draw.options[draw.index].subject).toBe("radius:3miles");
        await all(ann, hal);
        // Nothing of it yet, and nothing else may go first
        expect(hal.keys()).toEqual([1]);
        expect(ann.ledger.blockedNow()).toMatchObject({ why: "waiting" });

        serverTime += 10_000;
        // Bob does it, as Ann's phone is closed
        await all(bob);
        bob.draw.askDue();
        await all(bob, hal);
        expect(hal.data(draw.key)).toMatchObject({
            lat: hal.data(1).lat,
            lng: hal.data(1).lng,
            radius: 3,
            submittedAt: draw.at + 2500,
        });
        const [asked] = hal.ledger.asks.get().filter((a) => a.key === draw.key);
        expect(asked.cost).toBe(1);
        expect(hal.ledger.replyOf(draw.key)).toBeUndefined();
        hal.updateQuestionData(draw.key, { within: false, answered: true });
        await all(hal, ann);
        expect(ann.data(draw.key).answered).toBe(true);
    });

    it("lets a waiting question wait", async () => {
        const { ann, hal } = await randomized();
        expect(ann.ledger.ask({ key: 2 })).toBe("queued");
        vi.stubGlobal("document", {
            visibilityState: "visible",
            addEventListener: () => {},
            removeEventListener: () => {},
        });
        ann.ledger.startLedger();
        ann.draw.makeDraw(1, "metric");
        const { key } = drawOn(ann);
        await all(ann);
        expect(ann.ledger.queue.get()).not.toBeNull();
        serverTime += 5000;
        await all(ann, ann);
        await Promise.resolve();
        await all(ann, hal);
        expect(hal.keys().sort()).toEqual([1, key].sort());
        expect(ann.ledger.queue.get()).not.toBeNull();
    });

    it("keeps a question which misses something as a draft", async () => {
        const { ann, hal } = await game();
        ann.questions.set([
            ...ann.questions.get(),
            (await import("@/maps/schema")).questionSchema.parse({
                id: "thermometer",
                key: 3,
                data: {
                    latA: 49.6,
                    lngA: 6.1,
                    latB: 49.6,
                    lngB: 6.17,
                    answered: false,
                },
            }),
        ]);
        ann.submitQuestion(3);
        await all(ann, hal);
        hal.ledger.reply(3, "randomize");
        await all(hal, ann);
        const { subjectOf } = await import("@/lib/game/rules");
        const original = subjectOf(
            ann.questions.get().find((q) => q.key === 3)!,
        );
        // Until another distance comes up
        const reply = hal.ledger.replyOf(3)!;
        for (let seed = 0; ; seed++) {
            hal.ledger.writeRecords({ "q:reply-3": { ...reply, seed } });
            await all(hal, ann);
            ann.draw.makeDraw(3, "metric");
            const draw = ann.draw.draws.get().get(3)!;
            if (draw.options[draw.index].subject !== original) break;
            ann.ledger.writeRecords({
                [`q:draw-3_${draw.by}`]: null,
            });
        }
        const draw = ann.draw.draws.get().get(3)!;
        expect(draw.todo).toMatch(/^Send the start, then travel .+$/);
        serverTime += 3000;
        ann.draw.askDue();
        await all(ann, hal);
        expect(ann.stageOf(ann.questions.get().at(-1)!)).toBe("draft");
        expect(hal.keys()).toEqual([3]);
        expect(ann.ledger.blockedNow()).toMatchObject({ why: "waiting" });
        expect(ann.ledger.ask({ key: draw.key })).toBe("asked");
        await all(ann, hal);
        expect(hal.keys().sort()).toEqual([3, draw.key].sort());
    });

    it("refuses the undo once the draw was made", async () => {
        const { ann, hal } = await randomized();
        expect(hal.undo.replyUndoLeft(1)).toBeGreaterThan(0);
        ann.draw.makeDraw(1, "metric");
        await all(ann, hal);
        expect(hal.undo.replyUndoLeft(1)).toBe(0);
    });
});

describe("the house rules for Randomize", () => {
    const radius = "radius:3miles";

    it.each([undefined, true])(
        "may draw the same question (%s)",
        async (randomizeSame) => {
            const { ann } = await randomized();
            ann.changeHouseRules({ randomizeSame });
            const listed = ann.draw.poolFor(1, "imperial");
            expect(listed.map((x) => x.subject)).toContain(radius);
        },
    );

    it("can be told to draw another one", async () => {
        const { ann } = await randomized();
        ann.changeHouseRules({ randomizeSame: false });
        const listed = ann.draw.poolFor(1, "imperial");
        expect(listed.length).toBeGreaterThan(0);
        expect(listed.map((x) => x.subject)).not.toContain(radius);
        // The rest of the rules stay
        expect(ann.ledger.houseRules.get().veto).toBe("block");
    });

    it("lets the old question stand if no other is left", async () => {
        const { ann, hal } = await randomized();
        ann.changeHouseRules({ randomizeSame: false });
        const { catalog } = await import("@/lib/game/catalog");
        // Every other radius has been asked
        ann.ledger.writeRecords(
            Object.fromEntries(
                catalog("imperial", ann.ledger.sizeNow.get())
                    .filter((x) => x.type === "radius" && x.subject !== radius)
                    .map((x, i) => [
                        `q:ask-${i + 10}`,
                        {
                            key: i + 10,
                            type: "radius",
                            subject: x.subject,
                            label: x.label,
                            at: serverTime,
                            minutes: 5,
                            cost: 1,
                        },
                    ]),
            ),
        );
        expect(ann.draw.makeDraw(1, "imperial")).toBe("kept");
        await all(ann, hal);
        expect(hal.ledger.replyOf(1)).toBeUndefined();
    });

    it.each(["new", "rest"] as const)("gives the %s time", async (mode) => {
        const { ann, hal } = await game();
        ann.changeHouseRules({ randomizeTime: mode });
        ann.submitQuestion(1);
        await all(ann, hal);
        const [first] = hal.ledger.asks.get();
        serverTime += 2 * 60_000;
        hal.ledger.reply(1, "randomize");
        await all(hal, ann);
        ann.draw.makeDraw(1, "imperial");
        const { key, at } = drawOn(ann);
        // A rule changed later leaves the draw as it was made
        ann.changeHouseRules({
            randomizeTime: mode === "new" ? "rest" : "new",
        });
        serverTime += 3000;
        ann.draw.askDue();
        await all(ann, hal);
        const next = hal.ledger.asks.get().find((a) => a.key === key)!;
        expect(next.at).toBe(at + 2500);
        // The time runs from when it was sent
        const used = hal.ledger.replyOf(1)!.at - first.start!;
        expect(next.minutes).toBeCloseTo(
            mode === "new" ? first.minutes : first.minutes - used / 60_000,
            3,
        );
    });
});

describe("the number of a drawn question", () => {
    it("is that of the randomized one, without a gap", async () => {
        const { ann, bob, hal } = await randomized();
        ann.draw.makeDraw(1, "metric");
        const { key } = drawOn(ann);
        serverTime += 3000;
        ann.draw.askDue();
        ann.submitQuestion(2);
        await all(ann, hal, bob);
        for (const phone of [ann, bob, hal]) {
            const { numbersOf } = phone.numbering;
            const found = numbersOf(phone.questions.get());
            expect(found.get(1)).toBe(1);
            expect(found.get(key)).toBe(1);
        }
        expect(ann.numbering.numbersOf(ann.questions.get()).get(2)).toBe(2);
    });
});

describe("a drawn question which cannot be made", () => {
    it("does not stop what else is due", async () => {
        const { ann } = await randomized();
        ann.draw.makeDraw(1, "metric");
        const draw = drawOn(ann);
        ann.ledger.writeRecords({
            [`q:draw-1_${draw.by}`]: {
                ...draw,
                options: draw.options.map((x) => ({
                    ...x,
                    subject: "radius:999miles",
                    distance: undefined,
                })),
            },
        });
        vi.spyOn(console, "error").mockImplementation(() => {});
        serverTime += 3000;
        expect(() => ann.draw.askDue()).not.toThrow();
        expect(ann.ledger.blockedNow()).toBeNull();
    });
});

describe("one entry for a randomized question", () => {
    /** Draws for `from` and has it asked. */
    const drawNew = async (phones: Phone[], from = 1) => {
        const [ann] = phones;
        ann.draw.makeDraw(from, "metric");
        serverTime += 3000;
        ann.draw.askDue();
        await all(...phones, ...phones);
        return ann.draw.draws.get().get(from)!.key;
    };

    it("keeps the old one until the new one is there", async () => {
        const { ann, bob, hal } = await randomized();
        const phones = [ann, hal, bob];
        for (const phone of phones) expect(phone.entries()).toEqual([1]);
        ann.draw.makeDraw(1, "metric");
        await all(...phones);
        for (const phone of phones) expect(phone.entries()).toEqual([1]);
        const key = await drawNew(phones);
        for (const phone of phones) {
            expect(phone.entries()).toEqual([key]);
            expect(phone.replaced.originals.get()(key)).toMatchObject([
                { key: 1 },
            ]);
            expect(phone.replaced.standsFor(1)).toBe(key);
        }
    });

    it("leads to the new one from the old one", async () => {
        const { ann, hal, bob } = await randomized();
        const key = await drawNew([ann, hal, bob]);
        const stop = hal.replaced.followReplaced();
        hal.appearance.showQuestion(1, "questions");
        expect(hal.appearance.focusedQuestion.get()).toBe(key);
        stop();
    });

    it("shows the old one again when the new one is gone", async () => {
        const { ann, hal, bob } = await randomized();
        const key = await drawNew([ann, hal, bob]);
        ann.questions.set(ann.questions.get().filter((q) => q.key !== key));
        expect(ann.replaced.replaced.get().size).toBe(0);
        expect(ann.replaced.standsFor(1)).toBe(1);
        expect(ann.replaced.originals.get()(key)).toEqual([]);
    });

    it("has nothing to follow once the randomize is undone", async () => {
        const { ann, hal, bob } = await randomized();
        expect(hal.undo.undoReply(1)).toBe(true);
        await all(hal, ann, bob);
        for (const phone of [ann, hal, bob]) {
            expect(phone.entries()).toEqual([1]);
            expect(phone.replaced.replaced.get().size).toBe(0);
        }
    });

    it("lists every one of a chain, the latest first", async () => {
        const { ann, hal, bob } = await randomized();
        const second = await drawNew([ann, hal, bob]);
        hal.ledger.reply(second, "randomize");
        await all(hal, ann, bob);
        const third = await drawNew([ann, hal, bob], second);
        for (const phone of [ann, hal]) {
            expect(phone.entries()).toEqual([third]);
            expect(
                phone.replaced.originals
                    .get()(third)
                    .map((x) => x.key),
            ).toEqual([second, 1]);
            expect(phone.replaced.standsFor(1)).toBe(third);
        }
    });

    it("says when the same one was drawn again", async () => {
        const { ann, hal, bob } = await randomized();
        await setSeed(hal, "radius:3miles");
        await all(hal, ann, bob);
        ann.draw.makeDraw(1, "imperial");
        const key = await drawNew([ann, hal, bob]);
        expect(ann.replaced.originals.get()(key)[0].again).toBe(true);
    });

    it("has one marker on the map for a photo question", async () => {
        const { ann, hal, bob, ida } = await game();
        // The modules imported now are those of the phone made last
        const { createElement } = await import("react");
        const { renderToString } = await import("react-dom/server");
        const { PhotoChips } = await import("@/components/game/PhotoChips");
        const chips = () =>
            renderToString(createElement(PhotoChips)).match(
                /aria-label="Question \d+, photo/g,
            );
        ann.ledger.sendPhotoAsk(
            7,
            { subject: "photo:tree", label: "Photo: a tree" },
            serverTime,
        );
        await all(ann, hal, bob, ida);
        hal.ledger.reply(7, "randomize");
        await all(hal, ann, bob, ida);
        expect(chips()).toHaveLength(1);
        const key = await drawNew([ann, hal, bob, ida], 7);
        for (const phone of [ann, hal, bob, ida]) {
            expect(phone.ledger.askOf(7)).toBeDefined();
            expect(phone.ledger.askOf(key)).toBeDefined();
        }
        expect(chips()).toHaveLength(1);
    });

    it("works for photo questions", async () => {
        const { ann, hal, bob } = await game();
        ann.ledger.sendPhotoAsk(
            7,
            { subject: "photo:tree", label: "Photo: a tree" },
            serverTime,
        );
        await all(ann, hal, bob);
        hal.ledger.reply(7, "randomize");
        await all(hal, ann, bob);
        const key = await drawNew([ann, hal, bob], 7);
        for (const phone of [ann, hal]) {
            expect(phone.entries()).toEqual([key]);
            expect(phone.replaced.originals.get()(key)[0].label).toBe(
                "Photo: a tree",
            );
            expect(phone.replaced.replaced.get().has(7)).toBe(true);
        }
    });
});

describe("either side, at random or by hand", () => {
    const chosen = (phone: Phone) => {
        const draw = drawOn(phone);
        return draw.options[draw.index].subject;
    };
    /** Without the seekers' own draft. */
    const asked = (phone: Phone) =>
        phone
            .keys()
            .filter((key) => key !== 2)
            .sort();
    const reel = async (...phones: Phone[]) => {
        serverTime += 10_000;
        await all(...phones);
        // Each phone looks again whenever something arrives
        for (let i = 0; i < 2; i++) {
            for (const phone of phones) {
                if (!phone.hider.get().enabled) phone.draw.askDue();
            }
            await all(...phones, ...phones);
        }
    };

    it("lets the hiders draw, and the seekers' phone asks it", async () => {
        const { ann, bob, hal } = await randomized();
        hal.draw.makeDraw(1, "metric");
        expect(drawOn(hal).name).toBe("Hal");
        await reel(hal, ann, bob);
        expect(drawOn(ann)).toEqual(drawOn(hal));
        const { key } = drawOn(hal);
        expect(hal.data(key).submittedAt).toBeGreaterThan(0);
        expect(hal.keys().sort()).toEqual([1, key].sort());
    });

    it.each(["hal", "ann"] as const)("takes what %s enters", async (who) => {
        const phones = await randomized();
        const { ann, bob, hal } = phones;
        const by = phones[who];
        const { subject } = by.draw.poolFor(1, "metric").at(-1)!;
        by.draw.makeDraw(1, "metric", subject);
        expect(drawOn(by)).toMatchObject({ typed: true, index: 0 });
        await reel(by, ann, hal, bob);
        for (const phone of [ann, bob, hal]) {
            expect(chosen(phone)).toBe(subject);
        }
        expect(hal.data(drawOn(hal).key).submittedAt).toBeGreaterThan(0);
    });

    it("takes nothing which cannot be asked", async () => {
        const { hal } = await randomized();
        expect(hal.draw.makeDraw(1, "metric", "museum")).toBeUndefined();
        expect(hal.draw.draws.get().size).toBe(0);
    });

    // Several times, as chance decides whose draw counts at a tie
    it.each([1, 2, 3, 4, 5, 6])("ends in one outcome, %i", async () => {
        const { ann, bob, hal } = await randomized();
        const pool = ann.draw.poolFor(1, "metric");
        hal.draw.makeDraw(1, "metric", pool[0].subject);
        ann.draw.makeDraw(1, "metric", pool[1].subject);
        bob.draw.makeDraw(1, "metric");
        await reel(ann, hal, bob);
        await all(ann, hal, bob);
        for (const phone of [bob, hal]) {
            expect(drawOn(phone)).toEqual(drawOn(ann));
            expect(asked(phone)).toEqual([1, drawOn(ann).key].sort());
        }
    });

    it("corrects it, also once it was asked", async () => {
        const { ann, bob, hal } = await randomized();
        const pool = ann.draw.poolFor(1, "metric").map((x) => x.subject);
        ann.draw.makeDraw(1, "metric", pool[0]);
        await reel(ann, hal, bob);
        const wrong = drawOn(hal).key;
        expect(hal.keys()).toContain(wrong);
        expect(hal.draw.drawFixLeft(1)).toBe(0);

        // The house rules say how long
        ann.changeHouseRules({ undoSeconds: 300 });
        await all(ann, hal, bob);
        expect(hal.draw.drawFixLeft(1)).toBeGreaterThan(0);
        hal.draw.makeDraw(1, "metric", pool[2]);
        await reel(hal, ann, bob);
        await all(ann, hal, bob);
        for (const phone of [ann, bob, hal]) {
            expect(chosen(phone)).toBe(pool[2]);
            expect(asked(phone)).toEqual([1, drawOn(ann).key].sort());
        }
        expect(ann.data(drawOn(ann).key).submittedAt).toBeGreaterThan(0);
    });

    it("keeps one which is answered", async () => {
        const { ann, bob, hal } = await randomized();
        ann.changeHouseRules({ undoSeconds: 300 });
        const pool = ann.draw.poolFor(1, "metric").map((x) => x.subject);
        ann.draw.makeDraw(1, "metric", pool[0]);
        await reel(ann, hal, bob);
        hal.ledger.reply(drawOn(hal).key, "cannot");
        expect(hal.draw.drawFixLeft(1)).toBe(0);
        hal.draw.makeDraw(1, "metric", pool[1]);
        // One which crossed the answer does not count either
        bob.draw.makeDraw(1, "metric", pool[1]);
        await all(hal, bob, ann, hal, bob);
        await reel(ann, bob, hal);
        for (const phone of [ann, bob, hal])
            expect(chosen(phone)).toBe(pool[0]);
    });
});
