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
    const curses = await import("@/lib/game/curses");
    const place = await import("@/lib/game/cursePlace");
    const effects = await import("@/lib/game/curseEffects");
    const catalog = await import("@/lib/game/catalog");
    const model = await import("@/lib/game/model");
    const longShot = await import("@/lib/game/longShot");
    const mapInfo = await import("@/lib/game/mapInfo");
    const moving = await import("@/lib/game/move");
    const hangman = await import("@/lib/game/hangman");
    const specs = await import("@/lib/game/curseSpecs");
    const freeze = await import("@/lib/game/freeze");
    const check = await import("@/lib/game/check");
    const numbering = await import("@/lib/numbering");
    const passenger = await import("@/lib/game/passenger");
    const keepsakes = await import("@/lib/game/keepsakes");
    const notify = await import("@/lib/share/notify");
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
        curses,
        place,
        effects,
        catalog,
        model,
        longShot,
        mapInfo,
        moving,
        hangman,
        specs,
        freeze,
        check,
        numbering,
        passenger,
        keepsakes,
        notify,
        asking,
        rules,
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
    vi.spyOn(Date, "now").mockImplementation(() => serverTime);
    rooms = new Map();
    vi.stubGlobal("fetch", () => {
        throw new Error("No network in tests");
    });
});

type Pair = { ann: Phone; hal: Phone };

/** A seeker and a hider who know each other. */
async function pair(): Promise<Pair> {
    const { ann, hal } = await game();
    const stops = [ann.curses.watchCurses(), hal.curses.watchCurses()];
    void stops;
    await all(ann, hal);
    return { ann, hal };
}

const news = (phone: Phone) =>
    phone.seen.flatMap((e) => (e.type === "curse" ? [e.what] : []));

const draft = (patch = {}) => ({
    name: "Fog",
    task: "Wait",
    minutes: null,
    blocks: true,
    ...patch,
});

describe("the catalogue", () => {
    it("holds both sets, each curse once", async () => {
        const { curses } = await newPhone();
        const { CURSES, taskText } = curses;
        expect(CURSES.filter((c) => c.set === "base")).toHaveLength(24);
        expect(CURSES.filter((c) => c.set === "expansion")).toHaveLength(50);
        expect(new Set(CURSES.map((c) => c.id)).size).toBe(CURSES.length);
        expect(taskText("Go {2/5/15 km|1/3/10 miles} on", "medium")).toBe(
            "Go 5 km on",
        );
        for (const c of CURSES) {
            expect(c.ends === "time").toBe(!!c.minutes && c.ends === "time");
            expect(taskText(c.task, "large")).not.toContain("{");
        }
    });
});

describe("a curse", () => {
    it("arrives, blocks, is done and is lifted", async () => {
        const { ann, hal } = await pair();
        const id = hal.curses.play(draft());
        await all(hal, ann);
        expect(news(ann)).toEqual(["played"]);
        expect(news(hal)).toEqual([]);
        expect(ann.curses.popups.get()).toEqual([id]);
        expect(ann.ledger.blockedNow(serverTime)).toMatchObject({
            why: "hold",
            label: "Fog",
        });

        ann.curses.markDone(id);
        await all(ann, hal);
        expect(news(hal)).toEqual(["done"]);
        hal.curses.notYet(id);
        await all(hal, ann);
        expect(ann.curses.activeCurses(serverTime)[0].doneAt).toBeUndefined();

        hal.curses.lift(id);
        await all(hal, ann);
        expect(news(ann)).toEqual(["played", "lifted"]);
        expect(ann.ledger.blockedNow(serverTime)).toBeNull();
        expect(ann.curses.activeCurses(serverTime)).toEqual([]);
    });

    it("is not told again after a reload, nor when old", async () => {
        const { ann, hal } = await pair();
        hal.curses.play(draft());
        await all(hal, ann);
        const again = await newPhone(ann.disk);
        again.startRoomLoop();
        again.curses.watchCurses();
        await again.sync();
        expect(news(again)).toEqual([]);

        serverTime += 60 * 60_000;
        const late = await newPhone(new Map(hal.disk));
        late.disk.delete("curseTold");
        late.role("seeker");
        late.startRoomLoop();
        late.curses.watchCurses();
        await late.sync();
        expect(news(late)).toEqual([]);
    });

    it("runs out by itself", async () => {
        const { ann, hal } = await pair();
        hal.curses.play(draft({ minutes: 5 }));
        await all(hal, ann);
        expect(ann.curses.activeCurses(serverTime)).toHaveLength(1);
        serverTime += 6 * 60_000;
        expect(ann.curses.activeCurses(serverTime)).toEqual([]);
        expect(hal.curses.activeCurses(serverTime)).toEqual([]);
        expect(ann.ledger.blockedNow(serverTime)).toBeNull();
    });

    it("stays blocked while one of two is on", async () => {
        const { ann, hal } = await pair();
        const first = hal.curses.play(draft());
        hal.curses.play(draft({ name: "Short", minutes: 5 }));
        await all(hal, ann);
        expect(ann.curses.activeCurses(serverTime)).toHaveLength(2);
        expect(ann.curses.popups.get()).toHaveLength(2);
        const { reasonText } = await import("@/lib/game/catalog");
        const reason = () =>
            reasonText(ann.ledger.blockedNow(serverTime)!, serverTime, 0);
        expect(reason()).toBe("2 curses block questions, until lifted");
        hal.curses.lift(first);
        await all(hal, ann);
        expect(ann.ledger.blockedNow(serverTime)).toMatchObject({
            label: "Short",
        });
        expect(reason()).toMatch(/^Curse: Short, /);
    });

    it("unblocks first what still has to be carried, then fails", async () => {
        const { ann, hal } = await pair();
        const { CURSES, draftOf } = hal.curses;
        const egg = CURSES.find((c) => c.name === "Egg Partner")!;
        const id = hal.curses.play(draftOf(egg, "medium"));
        hal.curses.lift(id);
        await all(hal, ann);
        expect(ann.curses.activeCurses(serverTime)[0].blocks).toBe(false);
        expect(ann.ledger.blockedNow(serverTime)).toBeNull();
        ann.curses.fail(id, "seekers");
        await all(ann, hal);
        expect(hal.ledger.penalties.get()).toMatchObject([
            { minutes: -45, seekersAgree: true, hidersAgree: true },
        ]);
        expect(hal.curses.activeCurses(serverTime)).toEqual([]);
        expect(news(ann)).not.toContain("lifted");
    });

    it("of an older version counts and can be lifted", async () => {
        const { ann, hal } = await pair();
        hal.ledger.writeRecords({
            "q:hold": { from: serverTime, until: null, label: "Old" },
        });
        await all(hal, ann);
        expect(ann.curses.activeCurses(serverTime)).toMatchObject([
            { name: "Old", blocks: true },
        ]);
        hal.curses.lift("hold");
        await all(hal, ann);
        expect(ann.ledger.blockedNow(serverTime)).toBeNull();
    });

    it("is lifted by an agreed report", async () => {
        const { ann, hal } = await pair();
        hal.curses.play(draft());
        await all(hal, ann);
        serverTime += 60_000;
        ann.asking.reportBlock({
            why: "hold",
            since: serverTime - 30_000,
            lost: "time",
            key: 1,
            minutes: 5,
        });
        await all(ann, hal);
        hal.asking.agreeRequest(hal.ledger.requests.get()[0].id);
        await all(hal, ann);
        expect(ann.curses.activeCurses(serverTime)).toEqual([]);
        expect(ann.ledger.blockedNow(serverTime)).toBeNull();
    });

    it("tells hiders of a thermometer once", async () => {
        const { ann, hal } = await pair();
        ann.ledger.writeRecords({
            "q:travel-1": {
                key: 1,
                from: { lat: 49.6, lng: 6.1 },
                distance: { value: 1, unit: "kilometers" },
                at: serverTime,
            },
        });
        await all(ann, hal, hal);
        expect(hal.seen).toEqual([{ type: "travel", key: 1 }]);
        expect(ann.seen).toEqual([]);
    });
});

describe("cards of a randomized question", () => {
    it.each([1, 2])("come once, asked %i times before", async (times) => {
        const { cardsDue } = await import("@/components/game/CardReminder");
        const { cardsFor } = await import("@/lib/game/model");
        const ask = (key: number, cost: number) => ({
            key,
            type: "radius" as const,
            subject: "radius:3",
            label: "Radar",
            at: key,
            minutes: 5,
            cost,
        });
        // The same question drawn again gets a key of its own
        const list = [ask(1, times), ask(2, times)];
        const sent = [
            { key: 1, outcome: "randomize" as const, at: 2, revealAt: 2 },
            { key: 2, outcome: "answered" as const, at: 3, revealAt: 3 },
        ];
        expect(cardsFor(list[0], sent[0], null, 3)).toBeNull();
        expect(cardsDue(list, sent, null)).toEqual([
            {
                key: 2,
                label: "Radar",
                cards: { draw: 2, keep: 1, times },
            },
        ]);
    });

    it("do not raise the price of the same one", async () => {
        const { timesAsked } = await import("@/lib/game/model");
        const asked = { subject: "radius:3", key: 1 } as any;
        expect(
            timesAsked(
                "radius:3",
                [asked],
                [{ key: 1, outcome: "randomize" } as any],
            ),
        ).toBe(0);
    });
});

describe("curses which change the game", () => {
    it("change the zone and the bonuses until the round ends", async () => {
        const { ann, hal } = await pair();
        const { curseNamed, draftOf, play, deckDraft, parseDeck } = hal.curses;
        play(draftOf(curseNamed("Prosperous Home")!, "medium"));
        await all(hal, ann);
        expect(ann.ledger.zoneFactor.get()).toBe(1.5);
        serverTime += 1000;
        const [tiny] = parseDeck("7,tiny home").cards;
        play(deckDraft(tiny, "medium"));
        await all(hal, ann);
        expect(ann.ledger.zoneFactor.get()).toBe(0.75);
        expect(ann.ledger.bonusFactor.get()).toBe(1.5);
        expect(ann.curses.activeCurses(serverTime)[1].number).toBe("7");
    });

    it("tells when the spot is outside", async () => {
        const { curses } = await newPhone();
        const station = { lat: 49.6, lng: 6.1 };
        const spot = { lat: 49.603, lng: 6.1 };
        expect(curses.outsideZone(station, spot, 500, "meters")).toBe(false);
        expect(curses.outsideZone(station, spot, 250, "meters")).toBe(true);
    });

    it("takes a photo along, also later", async () => {
        const { ann, hal } = await pair();
        const id = hal.curses.play(draft());
        const photo = { id: "p", key: "k", width: 10, height: 10 };
        hal.curses.addProof(id, photo);
        await all(hal, ann);
        expect(ann.curses.activeCurses(serverTime)[0].photo).toEqual(photo);
        expect(news(ann)).toEqual(["played"]);
    });
});

describe("the list of numbered cards", () => {
    it("reads semicolons, quotes, a BOM and another order", async () => {
        const { curses } = await newPhone();
        const text =
            "\uFEFFName;Number;Blocks questions;What to do;Minutes\r\n" +
            '\r\nRight turn;1;;;\r\n"Gr\u00fc\u00dfe; laut";No. 2;ja;"Say ""hi""";10\r\n';
        expect(curses.parseDeck(text)).toEqual({
            cards: [
                {
                    number: "1",
                    name: "Right Turn",
                    task: "",
                    card: "right-turn",
                },
                {
                    number: "2",
                    name: "Gr\u00fc\u00dfe; laut",
                    task: 'Say "hi"',
                    minutes: 10,
                    blocks: true,
                },
            ],
            problems: [],
        });
    });

    it("reads Windows text and tabs without a header", async () => {
        const { curses } = await newPhone();
        const bytes = new Uint8Array([0x33, 0x09, 0x4d, 0xfc, 0x64, 0x65]);
        expect(curses.parseDeck(curses.decodeDeckFile(bytes)).cards).toEqual([
            { number: "3", name: "M\u00fcde", task: "" },
        ]);
    });

    it("names problems by line", async () => {
        const { curses } = await newPhone();
        const { problems, cards } = curses.parseDeck(
            "number,name,task,minutes,blocks\n1,A\n1,B\n\n2,\n,C\n3,D,,soon\n4,E,,,maybe",
        );
        expect(cards).toHaveLength(1);
        expect(problems).toEqual([
            "Line 3: number 1 is already on line 2",
            "Line 5: no name",
            "Line 6: no number",
            "Line 7: minutes must be a number",
            "Line 8: blocks questions must be yes or no",
        ]);
    });

    it("comes out as it went in, and reaches the others", async () => {
        const { ann, hal } = await pair();
        const { DECK_TEMPLATE, deckCsv, parseDeck, saveDeck } = hal.curses;
        const read = parseDeck(deckCsv(DECK_TEMPLATE));
        expect(read.problems).toEqual([]);
        expect(deckCsv(read.cards)).toBe(deckCsv(DECK_TEMPLATE));
        saveDeck(read.cards, "Hal");
        await all(hal, ann);
        expect(ann.ledger.curseDeck.get()?.cards).toEqual(read.cards);
    });

    it("counts what the app does for each curse", async () => {
        const { curses } = await newPhone();
        const all = curses.CURSES;
        console.log({
            total: all.length,
            factor: all.filter((c) => c.zoneFactor).length,
            blocks: all.filter((c) => c.blocks).length,
            timed: all.filter((c) => c.minutes).length,
            both: all.filter((c) => c.blocks && c.minutes).length,
            textOnly: all.filter(
                (c) => !c.blocks && !c.minutes && !c.zoneFactor,
            ).length,
        });
    });
});

describe("curses, pauses and results", () => {
    it("stands still while the game is paused", async () => {
        const { ann, hal } = await pair();
        const start = serverTime;
        hal.curses.play(draft({ minutes: 5 }));
        const clock = (pauses: { from: number; to: number | null }[]) =>
            hal.ledger.writeRecords({
                "q:game": {
                    size: "medium",
                    hidingFrom: start - 3_600_000,
                    hidingMinutes: 30,
                    seekFrom: null,
                    foundAt: null,
                    pauses,
                    team: "H",
                    hiders: [],
                },
            });
        clock([{ from: start + 60_000, to: null }]);
        await all(hal, ann);
        serverTime = start + 60 * 60_000;
        expect(ann.curses.activeCurses(serverTime)).toHaveLength(1);
        const resumed = serverTime;
        clock([{ from: start + 60_000, to: resumed }]);
        await all(hal, ann);
        const end = resumed + 4 * 60_000;
        expect(ann.ledger.hold.get()?.until).toBeGreaterThanOrEqual(
            end - 9_000,
        );
        expect(ann.ledger.blockedNow(end - 10_000)).toMatchObject({
            why: "hold",
        });
        expect(ann.curses.activeCurses(end + 10_000)).toEqual([]);
    });

    it("tells the seekers when one stops blocking", async () => {
        const { ann, hal } = await pair();
        const egg = hal.curses.curseNamed("Egg Partner")!;
        const id = hal.curses.play(hal.curses.draftOf(egg, "medium"));
        await all(hal, ann);
        hal.curses.lift(id);
        await all(hal, ann);
        expect(news(ann)).toEqual(["played", "freed"]);
    });

    it("counts a failed curse as a gain of the hiders", async () => {
        const { gainsOf, hidingTime } = await import("@/lib/game/model");
        const { ann, hal } = await pair();
        const egg = hal.curses.curseNamed("Egg Partner")!;
        const id = hal.curses.play(hal.curses.draftOf(egg, "medium"));
        await all(hal, ann);
        ann.curses.fail(id, "seekers");
        const penalties = ann.ledger.penalties.get();
        expect(gainsOf(penalties)).toEqual([
            { reason: "Curse of the Egg Partner", minutes: 45 },
        ]);
        const clock = {
            hidingFrom: 0,
            hidingMinutes: 0,
            seekFrom: 0,
            foundAt: 60_000,
            pauses: [],
        } as any;
        expect(hidingTime(clock, [], [], penalties, 60_000).penalty).toBe(0);

        ann.ledger.writeRecords({
            "q:game": { ...clock, team: "H", hiders: [], size: "medium" },
        });
        ann.rules.saveResult({ bonusMinutes: 10 });
        const saved = ann.ledger.results.get()[0];
        expect(saved).toMatchObject({
            bonus: 55 * 60_000,
            penalty: 0,
            gains: [{ reason: "Curse of the Egg Partner", minutes: 45 }],
        });
        ann.rules.correctBonus(saved.id, 0);
        expect(ann.ledger.results.get()[0].bonus).toBe(45 * 60_000);
    });
});

describe("the two home curses", () => {
    const set = async (first: string, second: string) => {
        const { ann, hal } = await pair();
        const playNamed = (name: string) =>
            hal.curses.play(
                hal.curses.draftOf(hal.curses.curseNamed(name)!, "medium"),
            );
        playNamed(first);
        serverTime += 1000;
        const newer = playNamed(second);
        await all(hal, ann);
        const now = () => ({
            zone: ann.ledger.zoneFactor.get(),
            bonus: ann.ledger.bonusFactor.get(),
            found: ann.rules.factorAt(ann.ledger.curses.get(), serverTime),
            shown: ann.curses.activeCurses(serverTime).map((c) => c.name),
        });
        return { ann, hal, newer, now };
    };

    it.each([
        ["Prosperous Home", "Tiny Home", { zone: 1.5, bonus: 1, found: 1 }],
        ["Tiny Home", "Prosperous Home", { zone: 0.5, bonus: 1.5, found: 1.5 }],
    ])("apply one after the other: %s, %s", async (first, second, alone) => {
        const { ann, hal, newer, now } = await set(first, second);
        expect(now()).toEqual({
            zone: 0.75,
            bonus: 1.5,
            found: 1.5,
            shown: [first, second],
        });
        const { zoneText } = await import("@/lib/game/curseEffects");
        expect(zoneText(0.5, 1, "375 m")).toBe(
            "Halves the hiding zones. With the other curse: radius 375 m",
        );
        expect(zoneText(0.5, 0, "250 m")).toBe(
            "Hiding zones are now half as wide: radius 250 m",
        );
        hal.curses.lift(newer);
        await all(hal, ann);
        expect(now()).toEqual({ ...alone, shown: [first] });
    });
});

describe("curses about questions", () => {
    const playNamed = (phone: Phone, name: string, more = {}) =>
        phone.curses.play({
            ...phone.curses.draftOf(phone.curses.curseNamed(name)!, "medium"),
            ...more,
        });

    /** The seekers ask a radar and the hiders answer it. */
    const round = async ({ ann, hal }: Pair, key: number) => {
        serverTime += 1000;
        ann.add(key);
        ann.submitQuestion(key);
        await all(ann, hal);
        hal.updateQuestionData(key, { within: false, answered: true });
        await all(hal, ann);
    };

    it("counts the next three questions and then ends", async () => {
        const phones = await pair();
        const { ann, hal } = phones;
        playNamed(hal, "Trickster");
        await all(hal, ann);
        const curse = () => ann.ledger.curses.get()[0];
        for (const key of [11, 12]) await round(phones, key);
        expect(ann.effects.questionsLeft(curse())).toBe(1);
        expect(ann.curses.activeCurses(serverTime)).toHaveLength(1);
        for (const key of [13, 14]) await round(phones, key);
        expect(ann.effects.countedBy(curse()).map((a) => a.key)).toEqual([
            11, 12, 13,
        ]);
        expect(ann.curses.activeCurses(serverTime)).toEqual([]);
    });

    it("bans three picked questions, also for a numbered card", async () => {
        const { ann, hal } = await pair();
        const [card] = hal.curses.parseDeck("4,Drained Brain").cards;
        hal.curses.play({
            ...hal.curses.deckDraft(card, "medium"),
            banned: ["radius:3miles"],
        });
        await all(hal, ann);
        expect(ann.effects.bannedBy("radius:3miles")).toBe("Drained Brain");
        expect(ann.effects.bannedBy("radius:1miles")).toBeNull();
        expect(
            ann.catalog.stateOf("radius:3miles", {
                asks: [],
                replies: [],
                rules: { veto: "again" },
                now: serverTime,
            }),
        ).toMatchObject({ blocked: true, curse: "Drained Brain" });
        ann.add(1);
        ann.ledger.writeRecords({ "q:queue": { key: 1 } });
    });

    it("has one category off, the same on all phones", async () => {
        const phones = await pair();
        const { ann, hal } = phones;
        playNamed(hal, "Spotty Memory");
        await all(hal, ann);
        const seen = new Set<string>();
        for (const key of [11, 12, 13, 14, 15, 16]) {
            const [mine] = ann.ledger.curses.get();
            const off = ann.effects.offType(mine);
            expect(hal.effects.offType(hal.ledger.curses.get()[0])).toBe(off);
            expect(ann.effects.bannedBy(`${off}:x`)).toBe("Spotty Memory");
            seen.add(off);
            await round(phones, key);
        }
        expect(seen.size).toBeGreaterThan(1);
    });
});

describe("curses with a die and a secret", () => {
    const ask = async ({ ann, hal }: Pair, key: number) => {
        serverTime += 1000;
        ann.add(key);
        ann.submitQuestion(key);
        await all(ann, hal);
    };

    it.each(["Void", "Chasm"])("%s rolls for three questions", async (name) => {
        const phones = await pair();
        const { ann, hal } = phones;
        hal.curses.play(
            hal.curses.draftOf(hal.curses.curseNamed(name)!, "medium"),
        );
        await all(hal, ann);
        const outcomes = [];
        for (const key of [11, 12, 13, 14]) {
            await ask(phones, key);
            const [roll] = ann.effects.rollsFor(key);
            expect(hal.effects.rollsFor(key)[0]?.value).toBe(roll?.value);
            const rolled = hal.effects.rolledReplies();
            const reply = rolled[`q:reply-${key}`];
            expect(reply?.outcome).toBe(roll?.outcome ?? undefined);
            // Never twice
            expect(hal.effects.rolledReplies()).toEqual({});
            outcomes.push(!!roll);
            hal.ledger.writeRecords(
                reply
                    ? rolled
                    : {
                          [`q:reply-${key}`]: {
                              key,
                              outcome: "answered",
                              at: serverTime,
                              revealAt: serverTime,
                          },
                      },
            );
            await all(hal, ann);
        }
        expect(outcomes).toEqual([true, true, true, false]);
    });

    it("gives cards for the secret question only", async () => {
        const phones = await pair();
        const { ann, hal } = phones;
        const id = hal.curses.play(
            hal.curses.draftOf(
                hal.curses.curseNamed("Gilded Inquiry")!,
                "medium",
            ),
        );
        hal.effects.setSecret(id, "radius:3miles");
        await all(hal, ann);
        expect(JSON.stringify(ann.ledger.records.get())).not.toContain(
            "radius:3miles",
        );
        await ask(phones, 11);
        expect(hal.effects.gildedFor(11)?.id).toBe(id);
        hal.ledger.reply(11, "veto", { reward: { draw: 3, keep: 3 } });
        hal.effects.gildedUsed(id);
        hal.curses.lift(id);
        expect(hal.effects.gildedFor(11)).toBeNull();
        const { cardsFor } = hal.model;
        expect(
            cardsFor(
                hal.ledger.askOf(11)!,
                hal.ledger.replyOf(11),
                null,
                serverTime,
            ),
        ).toEqual({ draw: 3, keep: 3, times: 1 });
        // The answer taken back: it can be played again
        hal.ledger.writeRecords({ "q:reply-11": null });
        expect(hal.effects.gildedFor(11)?.id).toBe(id);
    });
});

describe("curses about cards", () => {
    const at = async ({ ann, hal }: Pair, key: number) => {
        serverTime += 1000;
        ann.add(key);
        ann.submitQuestion(key);
        await all(ann, hal);
        hal.updateQuestionData(key, { within: false, answered: true });
        await all(hal, ann);
        const ask = hal.ledger.askOf(key)!;
        return hal.model.cardsFor(
            ask,
            undefined,
            null,
            serverTime,
            { veto: "block" },
            hal.effects.cardEffect(ask),
        );
    };
    const playNamed = async ({ ann, hal }: Pair, name: string) => {
        const id = hal.curses.play(
            hal.curses.draftOf(hal.curses.curseNamed(name)!, "medium"),
        );
        await all(hal, ann);
        return id;
    };

    it("draws one more for three questions, and keeps all", async () => {
        const phones = await pair();
        await playNamed(phones, "Overflowing Chalice");
        expect(await at(phones, 11)).toEqual({ draw: 3, keep: 1, times: 1 });
        await playNamed(phones, "Divine Blessing");
        expect(await at(phones, 12)).toMatchObject({ draw: 3, keep: 3 });
        await at(phones, 13);
        expect(await at(phones, 14)).toMatchObject({ draw: 2, keep: 2 });
        await playNamed(phones, "Empty Mind");
        expect(await at(phones, 15)).toBeNull();
    });

    it.each([
        ["radius:3miles", 3],
        ["radius:1miles", null],
    ])("rewards a prophecy of %s", async (foreseen, times) => {
        const phones = await pair();
        const id = await playNamed(phones, "Soothsayer");
        phones.hal.effects.setSecret(`${id}:0`, foreseen);
        const cards = await at(phones, 11);
        expect(cards?.times ?? null).toBe(times);
        const written = phones.hal.effects.toldProphecies();
        phones.hal.ledger.writeRecords(written);
        expect(
            Object.values(phones.hal.ledger.curses.get()[0].prophecies ?? {}),
        ).toEqual([times ? "right" : "wrong"]);
    });
});

describe("curses about place and time", () => {
    const playNamed = async ({ ann, hal }: Pair, name: string) => {
        const id = hal.curses.play(
            hal.curses.draftOf(hal.curses.curseNamed(name)!, "medium"),
        );
        await all(hal, ann);
        return id;
    };

    it("opens asking once the seekers moved far enough", async () => {
        const phones = await pair();
        const { ann } = phones;
        await playNamed(phones, "Blind Wanderer");
        const { checkPlace, progressOf } = ann.place;
        checkPlace({ lat: 49.6, lng: 6.1 });
        checkPlace({ lat: 49.62, lng: 6.1 });
        const [curse] = ann.curses.activeCurses(serverTime);
        expect(progressOf(curse, { lat: 49.62, lng: 6.1 })?.done).toBe(false);
        checkPlace({ lat: 49.66, lng: 6.1 });
        expect(ann.curses.activeCurses(serverTime)).toEqual([]);
        expect(JSON.stringify(ann.ledger.records.get())).not.toContain("49.66");
    });

    it("leads back to the last question", async () => {
        const phones = await pair();
        const { ann } = phones;
        serverTime += 1000;
        ann.add(11);
        ann.submitQuestion(11);
        await all(ann, phones.hal);
        serverTime += 1000;
        await playNamed(phones, "Rewind");
        const [curse] = ann.curses.activeCurses(serverTime);
        expect(ann.place.rewindTarget(curse)).toEqual({ lat: 49.6, lng: 6.1 });
        ann.place.checkPlace({ lat: 49.7, lng: 6.1 });
        expect(ann.curses.activeCurses(serverTime)).toHaveLength(1);
        ann.place.checkPlace({ lat: 49.6001, lng: 6.1 });
        expect(ann.curses.activeCurses(serverTime)).toEqual([]);
    });

    it("closes a circle around each question", async () => {
        const phones = await pair();
        const { ann } = phones;
        await playNamed(phones, "Plagued Word");
        expect(ann.place.closedCircles()).toEqual([]);
        serverTime += 1000;
        ann.add(11);
        ann.submitQuestion(11);
        expect(ann.place.closedCircles()).toMatchObject([{ radius: 2000 }]);
        expect(ann.place.inClosedCircle({ key: 11 })).toBe(true);
        serverTime += 61 * 60_000;
        expect(ann.place.closedCircles()).toEqual([]);
    });

    it("doubles the time hidden so far", async () => {
        const phones = await pair();
        const { hal } = phones;
        hal.ledger.writeRecords({
            "q:game": {
                size: "medium",
                hidingFrom: serverTime - 3_600_000,
                hidingMinutes: 30,
                seekFrom: null,
                foundAt: null,
                pauses: [],
                team: "H",
                hiders: [],
            },
        });
        await playNamed(phones, "Seventh Seal");
        expect(hal.model.gainsOf(hal.ledger.penalties.get())).toEqual([
            { reason: "Curse of the Seventh Seal", minutes: 30 },
        ]);
    });
});

/** Blocks all questions, or says which; "We are done" is offered. */
const BASE_GAME: [name: string, questions: string, done: boolean][] = [
    ["Luxury Car", "none", true],
    ["Bridge Troll", "none", true],
    ["Drained Brain", "3 questions banned", false],
    ["Water Weight", "none", true],
    ["Zoologist", "none", true],
    ["Egg Partner", "none", true],
    ["Jammed Door", "all", false],
    ["Spotty Memory", "One category off", false],
    ["Bird Guide", "none", true],
    ["Unguided Tourist", "none", true],
    ["Ransom Note", "none", true],
    ["Mediocre Travel Agent", "none", true],
    ["Impressionable Consumer", "none", true],
    ["U-Turn", "all", true],
    ["Cairn", "none", true],
    ["Distant Cuisine", "none", true],
    ["Lemon Phylactery", "none", true],
    ["Gambler's Feet", "all", false],
    ["Hidden Hangman", "none", true],
    ["Endless Tumble", "none", true],
    ["Right Turn", "all", false],
    ["Urban Explorer", "Not on transit", false],
    ["Overflowing Chalice", "all", false],
    ["Labyrinth", "none", true],
];

describe("the base game as in the rules", () => {
    it("has every card in the table", async () => {
        const { CURSES } = await import("@/lib/game/curses");
        expect(
            CURSES.filter((c) => c.set === "base").map((c) => c.name),
        ).toEqual(BASE_GAME.map(([name]) => name));
    });

    it.each(BASE_GAME)(
        "%s: questions %s, done %s",
        async (name, asks, done) => {
            const { curseNamed, draftOf, canBeDone } = await import(
                "@/lib/game/curses"
            );
            const card = curseNamed(name)!;
            expect(card.blocks ? "none" : (card.stops ?? "all")).toBe(asks);
            for (const size of ["small", "medium", "large"] as const) {
                const { minutes, ...draft } = draftOf(card, size);
                const until = minutes === null ? null : minutes * 60_000;
                expect(canBeDone({ ...draft, id: "a", at: 0, until })).toBe(
                    done,
                );
            }
        },
    );
});

describe("saying that a curse is done", () => {
    it("is offered unless it ends by time or with the round", async () => {
        const { curseNamed, draftOf, canBeDone } = await import(
            "@/lib/game/curses"
        );
        const of = (name: string, more: object = {}) => {
            const { minutes, ...draft } = draftOf(curseNamed(name)!, "medium");
            return canBeDone({
                ...draft,
                id: "a",
                at: 0,
                until: minutes === null ? null : minutes * 60_000,
                ...more,
            });
        };
        const own = { id: "b", name: "Own", task: "", at: 0, blocks: false };
        expect(canBeDone({ ...own, until: null, number: "7" })).toBe(true);
        expect(canBeDone({ ...own, until: 60_000 })).toBe(false);
        expect(canBeDone({ ...own, until: 60_000, blocks: true })).toBe(true);
        expect(of("Right Turn", { blocks: true })).toBe(false);
        expect(of("Seabird", { number: "3" })).toBe(true);
        expect(of("Tiny Home", { number: "4" })).toBe(false);
        expect(of("Tiny Home", { number: "4", blocks: true })).toBe(true);
        expect(of("Zipped Lip")).toBe(false);
        expect(of("Strongman", { number: "5" })).toBe(true);
    });
});

const MIN = 60_000;
const STATION = { id: "node/1", name: "Gare", lat: 49.6, lng: 6.13 };
const OTHER = { id: "node/2", name: "Bertrange", lat: 49.62, lng: 6.1 };
const stationAt = ({ id, name, lat, lng }: typeof STATION, stops?: object[]) =>
    ({
        ...turf.point([lng, lat], { id, name }),
        ...(stops && { stops }),
    }) as any;

/** A pair with the seekers on their way. */
async function seekingPair() {
    const { ann, hal } = await pair();
    hal.rules.startHiding({ minutes: 10, team: "" });
    hal.hider.set({ ...hal.hider.get(), station: STATION as any });
    serverTime += 11 * MIN;
    await all(hal, ann);
    return { ann, hal };
}

describe("what each card needs", () => {
    it("is said for every curse, without gaps", async () => {
        const { curses, specs } = await newPhone();
        const known = new Set(curses.CURSES.map((c) => c.id));
        expect(Object.keys(specs.SPECS).filter((id) => !known.has(id))).toEqual(
            [],
        );
        for (const { id, name } of curses.CURSES) {
            const spec = specs.SPECS[id];
            expect([name, spec?.details.length > 0]).toEqual([name, true]);
            for (const line of spec.details) {
                expect(curses.taskText(line, "small")).not.toContain("{");
            }
        }
    });

    it("asks for as many photos as the card", async () => {
        const { specs } = await newPhone();
        const { loadAreaCards } = await import("@/lib/game/areaCards");
        await loadAreaCards((await import("@/lib/areas")).AREA_PACKS);
        const wanted = (card: string, tools = {}) =>
            specs.shotsWanted({ card, tools });
        expect(wanted("mediocre-travel-agent")).toBe(3);
        expect(wanted("lux-3")).toBe(3);
        expect(wanted("lux-6")).toBe(5);
        expect(wanted("lux-10")).toBe(3);
        expect(wanted("luxury-car")).toBe(1);
        expect(wanted("quill")).toBe(5);
        expect(wanted("quill", { word: 5 })).toBe(11);
        const both = Object.entries(specs.SPECS)
            .filter(([, s]) => s.needsSubject)
            .map(([id]) => id);
        expect(both).toEqual(
            expect.arrayContaining([
                "luxury-car",
                "zoologist",
                "unguided-tourist",
                "archaeologist",
                "bargain-hunter",
                "pomologist",
            ]),
        );
    });
});

describe("pictures of a curse", () => {
    const ref = (id: string) => ({
        id,
        key: `k${id}`,
        width: 4,
        height: 3,
    });

    it("keeps those which two seekers send at once", async () => {
        const { ann, bob, hal } = await game();
        await all(ann, bob, hal);
        const id = hal.curses.play(
            draft({ card: "lux-3", subject: ref("car"), photo: ref("card") }),
        );
        await all(hal, ann, bob);
        ann.curses.addShot(id, ref("a"));
        serverTime += 10;
        bob.curses.addShot(id, ref("b"));
        await all(ann, bob, bob, ann, hal);
        for (const phone of [ann, bob, hal]) {
            const [curse] = phone.ledger.curses.get();
            const sent = phone.specs.shotsOf(curse).map((p) => p.id);
            expect([...sent].sort()).toEqual(["a", "b"]);
            const { pictures, cards } = phone.specs.cursePhotos([curse]);
            expect(pictures).toHaveLength(3);
            expect(cards.map((c) => c.photo.id)).toEqual(["card"]);
        }
        ann.curses.removeShot(id, "a");
        await all(ann, hal);
        const [curse] = hal.ledger.curses.get();
        expect(hal.specs.shotsOf(curse).map((p) => p.id)).toEqual(["b"]);
    });

    it("shows the one photo of an older app", async () => {
        const { specs } = await newPhone();
        const old = {
            donePhoto: ref("x"),
            shots: { y: { ...ref("y"), at: 1 } },
        };
        expect(specs.shotsOf(old).map((p) => p.id)).toEqual(["x", "y"]);
        expect(specs.shotsOf({ donePhoto: ref("x") })).toEqual([ref("x")]);
    });

    it("keeps the photos when the hiders say not yet", async () => {
        const { ann, hal } = await pair();
        const id = hal.curses.play(draft({ card: "luxury-car" }));
        await all(hal, ann);
        ann.curses.addShot(id, ref("a"));
        ann.curses.markDone(id);
        await all(ann, hal);
        hal.curses.notYet(id);
        await all(hal, ann);
        const [curse] = ann.ledger.curses.get();
        expect(curse.doneAt).toBeUndefined();
        expect(ann.specs.shotsOf(curse)).toHaveLength(1);
    });
});

describe("the Long Shot", () => {
    const SHOT = {
        lat: 49.6,
        lng: 6.11,
        km: 3,
        guessMinutes: 5,
        freezeMinutes: 10,
    };
    const shoot = async () => {
        const { ann, hal } = await seekingPair();
        const id = hal.curses.play(
            draft({ card: "long-shot", minutes: 15, shot: SHOT }),
        );
        await all(hal, ann);
        const curse = (phone: Phone) =>
            phone.ledger.curses.get().find((c) => c.id === id)!;
        const state = (phone: Phone) =>
            phone.longShot.shotState(curse(phone), serverTime);
        return { ann, hal, id, curse, state };
    };

    it("draws a circle which costs and counts nothing", async () => {
        const { ann, hal, curse } = await shoot();
        ann.mapInfo.drawInfo(curse(ann));
        ann.mapInfo.drawInfo(curse(ann));
        await all(ann, hal);
        for (const phone of [ann, hal]) {
            const drawn = phone.questions
                .get()
                .filter((q) => (q.data as any).curse);
            expect(drawn).toHaveLength(1);
            expect(drawn[0].data).toMatchObject({
                radius: 3,
                unit: "kilometers",
                within: true,
                answered: true,
            });
            expect(phone.ledger.asks.get()).toEqual([]);
            expect(phone.check.checkable(phone.questions.get(), [])).toEqual(
                [],
            );
            expect(phone.numbering.numbers.get().has(drawn[0].key)).toBe(false);
        }
        expect(ann.ledger.blockedNow(serverTime)).toMatchObject({
            why: "hold",
        });
    });

    it("gives a U-Turn an entry without a number, until taken back", async () => {
        const { ann, hal } = await seekingPair();
        ann.submitQuestion(1);
        await all(ann, hal);
        hal.ledger.reply(1, "answered", { patch: { within: true } });
        await all(hal, ann);
        const info = {
            from: { lat: 49.62, lng: 6.1 },
            to: { lat: 49.65, lng: 6.1, name: "Walferdange" },
        };
        const id = hal.curses.play(
            draft({ card: "u-turn", name: "U-Turn", info }),
        );
        await all(hal, ann);
        // Not gone, only not drawn yet
        ann.mapInfo.dropGone();
        const before = ann.numbering.numbers.get();
        const [curse] = ann.ledger.curses.get();
        expect(curse.info).toEqual(info);
        ann.mapInfo.drawInfo(curse);
        ann.mapInfo.dropGone();
        await all(ann, hal);
        const [entry] = ann.mapInfo.entriesOf(curse);
        for (const phone of [ann, hal]) {
            expect(phone.data(entry.key)).toMatchObject({
                curse: id,
                curseName: "U-Turn",
                cursePlace: "Walferdange",
                warmer: false,
            });
            expect(phone.ledger.asks.get().map((a) => a.key)).toEqual([1]);
            expect(phone.ledger.replies.get().map((r) => r.key)).toEqual([1]);
        }
        expect(ann.numbering.numbers.get()).toEqual(before);
        ann.updateQuestionData(entry.key, { hidden: true });
        ann.mapInfo.drawInfo(curse);
        expect(ann.data(entry.key).hidden).toBe(true);

        // Done is not taken back
        hal.curses.lift(id);
        await all(hal, ann);
        ann.mapInfo.dropGone();
        expect(ann.keys()).toContain(entry.key);
        hal.mapInfo.takeBack(id);
        await all(hal, ann);
        ann.mapInfo.dropGone();
        await all(ann, hal);
        expect(ann.keys()).toEqual([1, 2]);
        expect(hal.keys()).toEqual([1]);
    });

    it("says nothing with a curse that waits for an answer", async () => {
        const { ann, hal } = await seekingPair();
        ann.submitQuestion(1);
        await all(ann, hal);
        const info = { km: 8, around: [{ lat: 49.6, lng: 6.1 }] };
        hal.curses.playAfter(draft({ card: "landline", info }), 1);
        expect(hal.ledger.curseNext.get()!.curse).not.toHaveProperty("info");
    });

    it("ends with a right guess, on any stop of the station", async () => {
        const { ann, hal, id, state } = await shoot();
        expect(state(ann)).toBe("guessing");
        const hub = { ...STATION, id: "hub", name: "Gare Centrale" };
        expect(ann.longShot.sendGuess(id, hub)).toBe(true);
        expect(ann.longShot.sendGuess(id, OTHER)).toBe(false);
        await all(ann, hal);
        expect(state(hal)).toBe("checking");
        await hal.longShot.judgeGuesses(async () => [
            stationAt(hub, [stationAt(STATION)]),
        ]);
        await all(hal, ann);
        expect(state(ann)).toBe("right");
        expect(ann.curses.activeCurses(serverTime)).toEqual([]);
        expect(ann.ledger.blockedNow(serverTime)).toBeNull();
    });

    it("freezes after a wrong guess, from when it was made", async () => {
        const { ann, hal, id, curse, state } = await shoot();
        serverTime = curse(ann).at + 2 * MIN;
        ann.longShot.sendGuess(id, OTHER);
        await all(ann, hal);
        await hal.longShot.judgeGuesses(async () => [stationAt(OTHER)]);
        await all(hal, ann);
        expect(state(ann)).toBe("frozen");
        // The station is out for all seekers, until they bring it back
        const { disregardedStations } = ann;
        ann.longShot.ruleOutGuess(curse(ann), serverTime + 1);
        expect(disregardedStations.get()).toEqual([]);
        ann.longShot.ruleOutGuess(curse(ann));
        ann.longShot.ruleOutGuess(curse(ann));
        expect(disregardedStations.get()).toEqual([OTHER.id]);
        // Nothing about where they are
        expect(JSON.stringify(ann.ledger.records.get())).not.toContain("Gare");
        expect(ann.freeze.freezeNow(serverTime)?.until).toBe(
            curse(ann).at + 12 * MIN,
        );
        serverTime = curse(ann).at + 12 * MIN + 1;
        expect(state(ann)).toBe("over");
        expect(ann.freeze.freezeNow(serverTime)).toBeNull();
    });

    it("freezes without a guess, by itself", async () => {
        const { ann, id, curse, state } = await shoot();
        serverTime = curse(ann).at + 5 * MIN + 1;
        expect(state(ann)).toBe("frozen");
        expect(ann.longShot.sendGuess(id, STATION)).toBe(false);
        serverTime = curse(ann).at + 15 * MIN + 1;
        expect(state(ann)).toBe("over");
        expect(ann.ledger.blockedNow(serverTime)).toBeNull();
    });

    it("does not judge without stations unless it is surely right", async () => {
        const { ann, hal, id, state } = await shoot();
        ann.longShot.sendGuess(id, OTHER);
        await all(ann, hal);
        await hal.longShot.judgeGuesses(async () => {
            throw new Error("offline");
        });
        expect(state(hal)).toBe("checking");
        hal.longShot.giveVerdict(id, "wrong");
        expect(state(hal)).toBe("frozen");
    });
});

describe("the Travel Agent", () => {
    it("counts what a place gives away", async () => {
        const { ruledOutBy, stationsLeft } = await import(
            "@/lib/game/travelAgent"
        );
        const turf = await import("@turf/turf");
        const seekers = { lat: 49.6, lng: 6.1 };
        const place = { lat: 49.604, lng: 6.1 };
        const south = { lat: 49.4, lng: 6.1 };
        const north = { lat: 49.9, lng: 6.1 };
        // Its zone still reaches the other side
        const edge = { lat: 49.605, lng: 6.1 };
        expect(stationsLeft([south, north, edge], seekers, place, 500)).toBe(2);
        const out = ruledOutBy(seekers, place);
        // As the map draws it, where long lines do not stay straight
        const drawn = turf.toMercator(out);
        const isOut = (p: typeof south) =>
            turf.booleanPointInPolygon(turf.toMercator([p.lng, p.lat]), drawn);
        expect([north, place, seekers, south].map(isOut)).toEqual([
            true,
            true,
            false,
            false,
        ]);
    });

    it("is not done before the task is", async () => {
        const { tooEarly } = await import("@/lib/game/tooEarly");
        const early = (card: string, tools = {}, more = {}) =>
            tooEarly({ card, tools, ...more } as never, "medium", 600_000);
        const place = { name: "Park", lat: 49.6, lng: 6.1 };
        const trip = "mediocre-travel-agent";
        expect(early(trip, {}, { place })?.text).toContain("5 min");
        expect(early(trip, { spent: 300_000 }, { place })).toBeNull();
        expect(early("mind-meld")).not.toBeNull();
        expect(early("hidden-hangman", { mask: "R__ER" })).not.toBeNull();
        expect(early("hidden-hangman", { mask: "RIVER" })).toBeNull();
        expect(early("shrewd-critic", { missedAt: 500_000 })?.text).toContain(
            "Wait",
        );
        expect(early("shrewd-critic", { missedAt: 100_000 })).toBeNull();
        expect(early("queue", { spent: 1000 })?.soft).toBe(true);
        expect(early("egg-partner")).toBeNull();
    });

    it("stays with one phone while two seekers are apart", async () => {
        const { seekerGroups, seekersAt } = await import(
            "@/lib/game/travelAgent"
        );
        const seeker = (clientId: string, lat: number, at: number) =>
            ({
                clientId,
                name: clientId,
                role: "seeker",
                location: { lat, lng: 6.1, at },
            }) as never;
        const now = 1_000_000;
        const first = [seeker("a", 49.6, now - 5), seeker("b", 49.8, now)];
        const next = [seeker("a", 49.6, now), seeker("b", 49.8, now - 5)];
        expect(seekersAt(first, now)?.name).toBe("a");
        expect(seekersAt(next, now)?.name).toBe("a");
        expect(seekersAt(first, now, "b")?.name).toBe("b");
        expect(seekerGroups(first, now)).toHaveLength(2);
        // Together there is nothing to choose
        expect(
            seekerGroups([first[0], seeker("b", 49.6005, now)], now),
        ).toEqual([]);
    });

    it("allows only near the seekers and farther from the hiders", async () => {
        const { judgeTrip, rankTrips, travelRange } = await import(
            "@/lib/game/travelAgent"
        );
        expect(travelRange("medium")).toBe(500);
        expect(travelRange("large")).toBe(1000);
        const me = { lat: 49.6, lng: 6.1 };
        const seekers = { lat: 49.65, lng: 6.1 };
        const at = (name: string, lat: number, lng = 6.1) =>
            judgeTrip(
                { name, lat, lng },
                { me, seekers, range: 500, stations: [seekers] },
            );
        const far = at("Far", 49.66);
        const closer = at("Closer", 49.648);
        const good = at("Good", 49.653);
        const near = at("Near", 49.6505);
        expect(far.problem).toBe("Too far from the seekers");
        expect(closer.problem).toBe("Not farther from you than they are");
        expect([good.problem, near.problem]).toEqual([null, null]);
        expect(
            rankTrips([far, near, closer, good])
                .slice(0, 2)
                .map((t) => t.name),
        ).toEqual(["Good", "Near"]);
    });

    it("sends the place and one clock for all, which can be stopped", async () => {
        const { ann, hal } = await seekingPair();
        const place = { name: "Park", lat: 49.65, lng: 6.1 };
        const id = hal.curses.play(
            draft({ card: "mediocre-travel-agent", place }),
        );
        await all(hal, ann);
        expect(ann.ledger.curses.get()[0].place).toEqual(place);
        const from = serverTime;
        ann.curses.setTools(id, { arrived: "gps", since: from, spent: 0 });
        await all(ann, hal);
        const { watchTime } = await import("@/lib/game/travelAgent");
        const time = () =>
            watchTime(hal.ledger.curses.get()[0].tools, from + 3 * MIN);
        expect(time()).toEqual({ running: true, ms: 3 * MIN });
        ann.curses.setTools(id, { since: 0, spent: 2 * MIN });
        await all(ann, hal);
        expect(time()).toEqual({ running: false, ms: 2 * MIN });
    });

    it("leaves the souvenir to be kept once the holiday is over", async () => {
        const { ann, hal } = await seekingPair();
        const found = hal.curses.curseNamed("Mediocre Travel Agent")!;
        const id = hal.curses.play(hal.curses.draftOf(found, "small"));
        await all(hal, ann);
        ann.curses.markDone(id);
        await all(ann, hal);
        hal.curses.lift(id);
        await all(hal, ann);
        const [curse] = ann.curses.activeCurses(serverTime);
        expect(curse).toMatchObject({ id, blocks: false });
        expect(curse.failMinutes).toBe(30);
        expect(ann.ledger.blockedNow(serverTime)).toBeNull();
    });
});

describe("the Move card", () => {
    it("stops the clock, tells the old station and drops old answers", async () => {
        const { ann, hal } = await seekingPair();
        ann.submitQuestion(1);
        await all(ann, hal);
        expect(hal.moving.moveProblem(false, serverTime)).toMatch(/Answer/);
        hal.ledger.reply(1, "answered", { patch: { within: true } });
        await all(hal, ann);
        expect(hal.moving.moveProblem(true, serverTime)).toMatch(/endgame/);
        expect(hal.moving.moveProblem(false, serverTime)).toBeNull();

        expect(hal.moving.playMove(20)).toBe(true);
        await all(hal, ann);
        const clock = ann.ledger.gameClock.get()!;
        expect(ann.model.isPaused(clock, serverTime)).toBe(true);
        const move = ann.moving.lastMove()!;
        expect(move.from).toEqual({ name: "Gare", lat: 49.6, lng: 6.13 });
        expect(ann.freeze.freezeNow(serverTime)?.id).toContain("move-");

        ann.moving.forgetAnswers(ann.moving.oldAnswers(move, true));
        expect(ann.data(1).hidden).toBe(true);
        expect(ann.moving.oldAnswers(move, false)).toEqual([]);
        expect(ann.check.checkable(ann.questions.get(), [])).toEqual([]);

        hal.moving.leaveZone(move);
        expect(hal.hider.get().station).toBeNull();
        // One chosen meanwhile stays
        hal.hider.set({ ...hal.hider.get(), station: OTHER as any });
        hal.moving.leaveZone(move);
        expect(hal.hider.get().station).toEqual(OTHER);
        expect(JSON.stringify(ann.ledger.records.get())).not.toContain(
            "Bertrange",
        );

        // Hidden early: the clock goes on
        expect(hal.rules.resumeGame()).toBe(true);
        await all(hal, ann);
        expect(ann.model.isPaused(ann.ledger.gameClock.get(), serverTime)).toBe(
            false,
        );
        expect(ann.freeze.freezeNow(serverTime)).toBeNull();
    });

    it("lets the clock go on by itself", async () => {
        const { ann, hal } = await seekingPair();
        hal.moving.playMove(10);
        await all(hal, ann);
        serverTime += 10 * MIN;
        expect(ann.model.isPaused(ann.ledger.gameClock.get(), serverTime)).toBe(
            false,
        );
    });
});

describe("the Hidden Hangman", () => {
    const play = async () => {
        const { ann, hal } = await seekingPair();
        const id = hal.curses.play(draft({ card: "hidden-hangman" }));
        expect(hal.hangman.setWord(id, "Tröt")).toBe(false);
        expect(hal.hangman.setWord(id, "müsli")).toBe(true);
        await all(hal, ann);
        const guess = async (tools: Record<string, string>) => {
            ann.curses.setTools(id, tools);
            await all(ann, hal);
            hal.hangman.replyHangman();
            await all(hal, ann);
            return ann.ledger.curses.get().find((c) => c.id === id)!;
        };
        return { ann, hal, guess };
    };

    it("replies to letters and ends with the word", async () => {
        const { ann, guess } = await play();
        expect(JSON.stringify(ann.ledger.records.get())).not.toContain("MUSLI");
        let curse = await guess({ letters: "UX" });
        expect(curse.tools).toMatchObject({ mask: "_U___", wrong: 1 });
        curse = await guess({ guess: "MUSLI" });
        expect(curse.liftedAt).toBeDefined();
    });

    it("counts a wrong word like a wrong letter", async () => {
        const { guess } = await play();
        await guess({ letters: "X" });
        let curse = await guess({ guess: "SALAT" });
        expect(curse.tools).toMatchObject({ wrong: 2, guess: "" });
        curse = await guess({ letters: "XU" });
        expect(curse.tools).toMatchObject({ mask: "_U___", wrong: 2 });
        for (const word of ["APFEL", "BIRNE", "TISCH", "STUHL", "LAMPE"]) {
            curse = await guess({ guess: word });
        }
        expect(curse.tools).toMatchObject({ losses: 1, last: "MUSLI" });
    });

    it("makes them wait after a loss, and ends by itself", async () => {
        const { ann, guess } = await play();
        const curse = await guess({ letters: "ABCDEFG" });
        expect(curse.tools).toMatchObject({ losses: 1, last: "MUSLI" });
        expect(curse.liftedAt).toBeUndefined();
        const wait = ann.hangman.hangmanWait(curse);
        expect(wait).toBeGreaterThan(serverTime);
        if (curse.until !== null) {
            serverTime = curse.until + 1;
            expect(ann.curses.activeCurses(serverTime)).toEqual([]);
        }
    });
});

describe("an answer with a curse after it", () => {
    it("is found for the same sheet", async () => {
        const { answerWith } = await import("@/components/curses/AnswerFirst");
        const reply = (key: number, revealAt: number) =>
            ({ key, outcome: "answered", at: revealAt, revealAt }) as any;
        const list = [reply(1, 100_000), reply(2, 500_000), reply(3, 900_000)];
        const with_ = (at: number, after?: number, now = 600_000) =>
            answerWith({ at, after }, list, now)?.key;
        expect(with_(500_000, 2)).toBe(2);
        expect(with_(540_000)).toBe(2);
        expect(with_(700_000)).toBeUndefined();
        // Held back: not a word before its time
        expect(with_(600_000, 3)).toBeUndefined();
    });
});

describe("the revised cards", () => {
    const named = async ({ ann, hal }: Pair, name: string, more = {}) => {
        const id = hal.curses.play({
            ...hal.curses.draftOf(hal.curses.curseNamed(name)!, "medium"),
            ...more,
        });
        await all(hal, ann);
        return id;
    };

    it("compares the prices of the two cars", async () => {
        const phones = await pair();
        const { ann, hal } = phones;
        const id = await named(phones, "Luxury Car", {
            values: { price: "35000" },
        });
        const { answerProblem, answered } = ann.specs;
        const [curse] = ann.ledger.curses.get();
        expect(answerProblem(curse, {})).toBeTruthy();
        expect(answerProblem(curse, { price: "35000" })).toBeTruthy();
        expect(answerProblem(curse, { price: "35001" })).toBeNull();
        ann.curses.setAnswers(id, { price: "35001" });
        ann.curses.markDone(id);
        await all(ann, hal);
        expect(answered(hal.ledger.curses.get()[0])[0].value).toMatch(
            /^35\s001 €$/,
        );
    });

    it("tells the other phone who failed and for how many minutes", async () => {
        const phones = await pair();
        const { ann, hal } = phones;
        const id = await named(phones, "Water Weight");
        ann.curses.fail(id, "seekers");
        await all(ann, hal);
        const [curse] = hal.ledger.curses.get();
        expect(curse.failed).toMatchObject({ side: "seekers", minutes: 30 });
        const [notice] = hal.notify.curseNews(curse, true, serverTime);
        expect(notice.title).toBe("Failed: Water Weight");
        expect(notice.body).toContain("30 min");
    });

    it("asks at the catch, and a loss counts for the hiders", async () => {
        const phones = await pair();
        const { ann, hal } = phones;
        const id = await named(phones, "Egg Partner");
        const clock = { hidingFrom: 0, foundAt: serverTime } as any;
        // Still to be fetched
        expect(ann.keepsakes.keepsakesOf(clock)).toEqual([]);
        hal.curses.lift(id);
        await all(hal, ann);
        expect(ann.keepsakes.isKeptOpen(clock)).toBe(true);
        ann.keepsakes.answerKept(ann.ledger.curses.get()[0], false);
        await all(ann, hal);
        expect(hal.keepsakes.isKeptOpen(clock)).toBe(false);
        expect(hal.keepsakes.lostGains(clock)).toMatchObject([{ minutes: 45 }]);
        hal.keepsakes.answerKept(hal.ledger.curses.get()[0], true);
        expect(hal.keepsakes.lostGains(clock)).toEqual([]);
    });

    it("blocks the passenger until it is over or an emergency", async () => {
        const phones = await pair();
        const { ann, hal } = phones;
        const clientId = ann.room.get()!.clientId;
        await named(phones, "Passenger Princess", {
            passenger: { clientId, name: "Ann" },
        });
        const list = (...roles: string[]) =>
            roles.map((role, i) => ({ clientId: `${i}`, role })) as any;
        const { blockedBy } = ann.passenger;
        blockedBy.listen(() => {});
        // Never a seeker alone
        ann.players.set(list("hider", "seeker"));
        expect(blockedBy.get()).toBeNull();
        ann.players.set(list("hider", "seeker", "seeker"));
        expect(blockedBy.get()?.name).toBe("Passenger Princess");
        hal.passenger.blockedBy.listen(() => {});
        expect(hal.passenger.blockedBy.get()).toBeNull();
        ann.passenger.leavePassenger(blockedBy.get()!);
        expect(blockedBy.get()).toBeNull();
        await all(ann, hal);
        const [curse] = hal.ledger.curses.get();
        expect(hal.notify.curseNews(curse, true, serverTime)).toHaveLength(1);
    });
});
