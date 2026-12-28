import { expect, test } from "vitest";

import { isCombinable, mergeCurse, mergeQuestion } from "@/lib/share/merge";
import {
    applyResponse,
    createRoomState,
    markSent,
    type Merge,
    outgoingChanges,
    type PlainEntry,
    type RoomRecords,
    type RoomState,
    trackLocal,
} from "@/lib/share/room";

import {
    applyChanges,
    parseSyncRequest,
    type StoredEntry,
} from "../worker/src/logic";

type Data = Record<string, unknown>;
const KEY = "q:1";
const START: Data = {
    lat: 1,
    lng: 1,
    radius: 5,
    unit: "miles",
    color: "red",
    within: true,
    answered: false,
};
const radius = (data: Data = {}) => ({
    id: "radius",
    key: 1,
    data: { ...START, ...data },
});
const matching = (data: Data = {}) => ({
    id: "matching",
    key: 1,
    data: {
        lat: 1,
        lng: 1,
        type: "zone",
        cat: { adminLevel: 3 },
        answered: false,
        ...data,
    },
});

/* mergeCurse */

const curse = { id: "a", name: "Fog", at: 1, blocks: true, until: null };

test("a lifted curse stays lifted when a seeker says done later", () => {
    const done = { ...curse, doneAt: 9 };
    const lifted = { ...curse, liftedAt: 5 };
    for (const mineIsLater of [true, false]) {
        const options = { mineIsLater };
        expect(mergeCurse(curse, done, lifted, options).liftedAt).toBe(5);
        expect(mergeCurse(curse, lifted, done, options).liftedAt).toBe(5);
    }
});

test("an unblocked curse does not block again", () => {
    const done = { ...curse, doneAt: 9 };
    const freed = { ...curse, blocks: false, freedAt: 5 };
    const result = mergeCurse(curse, done, freed, { mineIsLater: true });
    expect(result).toEqual(freed);
});

test("two photos of a curse are never mixed", () => {
    const one = { ...curse, donePhoto: { id: "1", key: "k1" } };
    const two = { ...curse, donePhoto: { id: "2", key: "k2" } };
    expect(mergeCurse(curse, one, two, { mineIsLater: true })).toEqual(one);
    expect(mergeCurse(curse, one, two)).toEqual(two);
});

/* mergeQuestion */

test("a new aim does not become the end of a thermometer just started", () => {
    const thermometer = (data: Data) => ({
        id: "thermometer",
        key: 1,
        data: { latA: 1, lngA: 1, latB: 2, lngB: 2, answered: false, ...data },
    });
    const started = thermometer({
        latB: 1,
        lngB: 1.00001,
        endAtStart: { lat: 2, lng: 2 },
    });
    const moved = thermometer({ latB: 3, lngB: 3 });
    for (const mineIsLater of [true, false]) {
        const options = { mineIsLater };
        for (const [mine, theirs] of [
            [moved, started],
            [started, moved],
        ]) {
            expect(
                mergeQuestion(thermometer({}), mine, theirs, options)?.value,
            ).toEqual(started);
        }
    }
});

test("different fields are both kept", () => {
    expect(
        mergeQuestion(
            radius(),
            radius({ lat: 2, lng: 2 }),
            radius({ radius: 9, color: "blue" }),
        ),
    ).toEqual({
        value: radius({ lat: 2, lng: 2, radius: 9, color: "blue" }),
        lost: {},
        lostBy: {},
    });
});

test("a pin is one field, and the later edit of it wins", () => {
    const mine = radius({ lat: 2 });
    const theirs = radius({ lng: 3 });
    const merge = (mineIsLater: boolean) =>
        mergeQuestion(radius(), mine, theirs, { mineIsLater });
    expect(merge(true)).toEqual({
        value: mine,
        lost: { lat: 1, lng: 3 },
        lostBy: { lat: "theirs", lng: "theirs" },
    });
    expect(merge(false)).toEqual({
        value: theirs,
        lost: { lat: 2, lng: 1 },
        lostBy: { lat: "mine", lng: "mine" },
    });
    // Both phones choose the same
    expect(
        mergeQuestion(radius(), theirs, mine, { mineIsLater: false })!.value,
    ).toEqual(merge(true)!.value);
});

test("the two pins of a thermometer are separate", () => {
    const at = (data: Data) => ({
        id: "thermometer",
        key: 1,
        data: { latA: 1, lngA: 1, latB: 1, lngB: 1, answered: false, ...data },
    });
    const result = mergeQuestion(at({}), at({ latA: 2 }), at({ lngB: 2 }))!;
    expect(result.value).toEqual(at({ latA: 2, lngB: 2 }));
    expect(result.lost).toEqual({});
});

test("a new type brings its own fields, whoever was later", () => {
    const mine = matching({ type: "airport", cat: undefined });
    const theirs = matching({ cat: { adminLevel: 7 }, lat: 2 });
    for (const mineIsLater of [true, false]) {
        const result = mergeQuestion(matching(), mine, theirs, { mineIsLater });
        const { value, lost } = result!;
        expect((value as any).data).toEqual({
            lat: 2,
            lng: 1,
            type: "airport",
            answered: false,
        });
        expect(lost).toEqual({
            cat: { adminLevel: 7 },
            type: "zone",
        });
    }
    const other = mergeQuestion(radius(), radius({ radius: 6 }), matching())!;
    expect(other.value).toEqual(matching());
    // The unit belongs to the number
    expect(other.lost).toEqual({ radius: 6, unit: "miles" });
});

test("a sent question is taken as it is", () => {
    const sent = radius({ lat: 2, submittedAt: 100 });
    const draft = radius({ radius: 9 });
    expect(mergeQuestion(radius(), sent, draft)).toMatchObject({
        value: sent,
        lost: { radius: 9 },
    });
    expect(
        mergeQuestion(radius(), draft, sent, { mineIsLater: true }),
    ).toMatchObject({ value: sent, lost: { radius: 9 } });
    // Both: the hiders have already seen the first
    const second = radius({ radius: 9, submittedAt: 200 });
    expect(
        mergeQuestion(radius(), second, sent, { mineIsLater: true })!.value,
    ).toBe(sent);
    // From then on, and for anything else, nothing is combined
    expect(mergeQuestion(sent, draft, sent)).toBeUndefined();
    expect(mergeQuestion(radius(), null, draft)).toBeUndefined();
    expect(mergeQuestion(null, draft, radius())).toBeUndefined();
    expect(isCombinable(KEY, sent, draft)).toBe(false);
    expect(isCombinable(KEY, radius(), sent)).toBe(true);
    expect(isCombinable("area", radius(), radius())).toBe(false);
});

/* In a room */

class Server {
    now = 1_000_000;
    rev = 0;
    stored = new Map<string, StoredEntry>();

    constructor(private old = false) {}

    sync(since: number, changes: PlainEntry[]) {
        const request = parseSyncRequest({
            clientId: "x",
            name: "",
            since,
            changes: changes.map(({ value, ...e }) => ({
                ...e,
                blob:
                    value === null
                        ? null
                        : Buffer.from(JSON.stringify(value)).toString(
                              "base64url",
                          ),
            })),
        })!;
        if (this.old) request.changes.forEach((c) => delete c.base);
        const result = applyChanges(
            [...this.stored.values()],
            this.rev,
            request,
            this.now,
        )!;
        this.rev = result.rev;
        for (const e of result.write) this.stored.set(e.key, e);
        return {
            now: this.now,
            rev: this.rev,
            changes: result.changes.map(({ blob, ...e }) => ({
                ...e,
                value:
                    blob === null
                        ? null
                        : JSON.parse(Buffer.from(blob, "base64url").toString()),
            })),
        };
    }
}

class Phone {
    state: RoomState;
    local: RoomRecords = {};
    lost: Data[] = [];

    constructor(
        private server: Server,
        id: string,
        private skew = 0,
        /** An app from before drafts were combined. */
        private old = false,
    ) {
        this.state = createRoomState(id);
        this.sync();
    }

    private merge: Merge = (_key, base, mine, theirs, options) => {
        const result = mergeQuestion(base, mine, theirs, options);
        if (result && Object.keys(result.lost).length)
            this.lost.push(result.lost);
        return result?.value;
    };

    private get options() {
        return this.old ? {} : { combinable: isCombinable, merge: this.merge };
    }

    get data() {
        return (this.local[KEY] as ReturnType<typeof radius>)?.data as Data;
    }

    put(value: unknown) {
        this.server.now += 1000;
        this.local = { ...this.local, [KEY]: value };
        this.state = trackLocal(
            this.state,
            this.local,
            this.server.now + this.skew,
            this.options.combinable,
        );
    }

    set(data: Data) {
        this.put(radius({ ...this.data, ...data }));
    }

    /** Returns the request on its way; it returns the response. */
    send() {
        const sent = outgoingChanges(this.state);
        this.state = JSON.parse(JSON.stringify(markSent(this.state, sent)));
        const { rev } = this.state;
        return () => {
            const response = this.server.sync(rev, sent);
            return () => {
                const result = applyResponse(
                    this.state,
                    this.local,
                    sent,
                    response,
                    this.server.now + this.skew,
                    this.options,
                );
                this.state = JSON.parse(JSON.stringify(result.state));
                this.local = result.records;
            };
        };
    }

    sync() {
        this.send()()();
    }
}

function settle(phones: Phone[], rounds = phones.length + 1) {
    for (let i = 0; i < rounds; i++) phones.forEach((p) => p.sync());
    for (const p of phones) {
        expect(p.local).toEqual(phones[0].local);
        expect(outgoingChanges(p.state)).toEqual([]);
    }
}

function pair(server = new Server(), oldB = false) {
    const a = new Phone(server, "a");
    const b = new Phone(server, "b", 0, oldB);
    a.put(radius());
    settle([a, b]);
    return { server, a, b };
}

test("the reported bug: a move and a radius made from an older copy", () => {
    const { a, b } = pair();
    a.set({ lat: 2, lng: 2 });
    a.sync();
    b.set({ radius: 9 });
    settle([b, a]);
    expect(a.data).toEqual({ ...START, lat: 2, lng: 2, radius: 9 });
    expect([a.lost, b.lost]).toEqual([[], []]);
});

test("both moved the pin: the later one stays, the other is reported", () => {
    const { a, b } = pair();
    a.set({ lat: 2, lng: 2 });
    b.set({ lat: 3, lng: 3 });
    settle([a, b]);
    expect(a.data).toMatchObject({ lat: 3, lng: 3 });
    expect(b.lost).toEqual([{ lat: 2, lng: 2 }]);

    a.set({ lat: 4, lng: 4 });
    b.set({ lat: 5, lng: 5 });
    settle([b, a]);
    expect(b.data).toMatchObject({ lat: 5, lng: 5 });
    expect(a.lost).toEqual([{ lat: 4, lng: 4 }]);
});

test("sending wins from a draft edit made meanwhile, also from a later one", () => {
    const { a, b } = pair();
    a.set({ submittedAt: 5 });
    a.sync();
    b.set({ radius: 9 });
    settle([b, a]);
    expect(b.data).toEqual({ ...START, submittedAt: 5 });
    expect(b.lost).toEqual([{ radius: 9 }]);
});

test("a lost response does not turn my own edit against me", () => {
    const { a, b } = pair();
    a.set({ radius: 7 });
    a.send()(); // arrived, but a never hears of it
    b.sync();
    b.set({ color: "blue" });
    b.sync();
    a.set({ radius: 5 }); // back to what it was
    settle([a, b]);
    expect(b.data).toEqual({ ...START, color: "blue" });
    expect(a.lost).toEqual([]);
});

test("a pending edit stored by the previous app version still works", () => {
    const { a, b } = pair();
    a.set({ radius: 7 });
    delete a.state.records[KEY].pending!.base;
    b.set({ color: "blue" });
    b.sync();
    a.set({ radius: 8 });
    expect(outgoingChanges(a.state)[0]).not.toHaveProperty("base");
    settle([a, b]);
    expect(b.data).toEqual({ ...START, radius: 8 });
});

test("the server refuses an edit of another version, however new", () => {
    const stored = {
        key: KEY,
        updatedAt: 100,
        clientId: "a",
        blob: "x",
        rev: 3,
    };
    const current = { key: KEY, updatedAt: 100, clientId: "a", blob: "x" };
    const apply = (base: any, updatedAt = 200) =>
        applyChanges(
            [stored],
            3,
            {
                since: 3,
                changes: [
                    { key: KEY, updatedAt, clientId: "b", blob: "y", base },
                ],
            },
            1000,
        )!;
    for (const base of [
        null,
        { updatedAt: 99, clientId: "a" },
        { updatedAt: 100, clientId: "b" },
    ]) {
        expect(apply(base)).toEqual({ rev: 3, write: [], changes: [current] });
    }
    const right = { updatedAt: 100, clientId: "a" };
    expect(apply(right).write).toEqual([
        { key: KEY, updatedAt: 200, clientId: "b", blob: "y", rev: 4 },
    ]);
    // Stored as newer in any case, or the others would not take it over
    expect(apply(right, 50).write[0].updatedAt).toBe(101);
    expect(apply(undefined, 50).write).toEqual([]);
    expect(
        parseSyncRequest({
            clientId: "a",
            name: "",
            since: 0,
            changes: [{ ...current, base: { updatedAt: "1" } }],
        }),
    ).toBeNull();
});

/* At random */

const randomFrom = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Few values, so that phones often put something back or agree by chance. */
const EDITS: ((n: number) => Data)[] = [
    (n) => ({ lat: n, lng: n }),
    (n) => ({ radius: n }),
    (n) => ({ color: ["red", "blue", "green"][n % 3] }),
    (n) => ({ within: n % 2 === 0 }),
    (n) => ({ note: n }),
];

function play(seed: number, server: Server, own: boolean, oldPhone = false) {
    const random = randomFrom(seed);
    const pick = (n: number) => Math.floor(random() * n);
    const phones = ["a", "b", "c"].map(
        (id, i) =>
            new Phone(
                server,
                id,
                [0, 3_600_000, -90_000][i],
                oldPhone && i === 2,
            ),
    );
    phones[0].put(radius());
    /** One request of each phone at a time, somewhere between the two. */
    const way: ((() => unknown) | null)[] = [null, null, null];
    /** Per kind of edit: who made one, and what the last of each was. */
    const made = EDITS.map(() => new Map<number, Data>());

    for (let step = 0; step < 120; step++) {
        const i = pick(3);
        const phone = phones[i];
        if (phone.data && random() < 0.4) {
            // Phone 0 has two kinds of edit to itself, the others one each
            const mine = [[0, 3], [1], [2]][i];
            const field = own ? mine[pick(mine.length)] : pick(5);
            const data = EDITS[field](pick(4));
            const isSame = Object.keys(data).every(
                (k) => data[k] === phone.data[k],
            );
            if (isSame) continue;
            phone.set(data);
            made[field].set(i, data);
        } else if (random() < 0.15) {
            way[i] = null; // The request or the response is lost
        } else {
            const next = (way[i] ?? phone.send()) as () => unknown;
            const result = way[i] === null ? next : next();
            way[i] = (result as (() => unknown) | undefined) ?? null;
        }
    }
    settle(phones, 6);
    return { phones, made };
}

test("three phones at random: all the same, nothing uncontested lost", () => {
    let checked = 0;
    for (let seed = 0; seed < 1500; seed++) {
        const own = seed % 2 === 0;
        const { phones, made } = play(seed, new Server(), own);
        for (const by of made) {
            if (by.size !== 1) continue;
            checked++;
            const [last] = by.values();
            expect(phones[0].data, `seed ${seed}`).toMatchObject(last);
        }
        if (own) {
            // Nobody touched a field of another: nothing to report
            expect(phones.flatMap((p) => p.lost)).toEqual([]);
        }
    }
    expect(checked).toBeGreaterThan(1500);
});

test("with an old server or an old phone they still end up the same", () => {
    for (let seed = 0; seed < 300; seed++) {
        play(seed, new Server(true), false);
        play(seed, new Server(), false, true);
    }
});
