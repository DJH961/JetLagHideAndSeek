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
            { reason: "Curse of Egg Partner", minutes: 45 },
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
            gains: [{ reason: "Curse of Egg Partner", minutes: 45 }],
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
            const off = ann.effects.offType(mine, false);
            expect(hal.effects.offType(hal.ledger.curses.get()[0], false)).toBe(
                off,
            );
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
        const { cardsFor } = hal.model;
        expect(
            cardsFor(
                hal.ledger.askOf(11)!,
                hal.ledger.replyOf(11),
                null,
                serverTime,
            ),
        ).toEqual({ draw: 3, keep: 3, times: 1 });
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
        phones.hal.effects.setSecret(id, foreseen);
        const cards = await at(phones, 11);
        expect(cards?.times ?? null).toBe(times);
        const written = phones.hal.effects.toldProphecies();
        phones.hal.ledger.writeRecords(written);
        expect(phones.hal.ledger.curses.get()[0].prophecy).toBe(
            times ? "right" : "wrong",
        );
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
            { reason: "Curse of Seventh Seal", minutes: 30 },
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
