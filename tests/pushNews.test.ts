/** The pop-ups, and that the service worker says the same as the app. */
import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import type { Reply, Request, Trap } from "@/lib/game/model";
import {
    signal,
    SOUNDS,
    strongest,
    TOGETHER_MS,
    wavOf,
} from "@/lib/share/alerts";
import { encryptJson, exportKey, generateKey } from "@/lib/share/crypto";
import {
    checkedEntries,
    correctionNotice,
    curseNotice,
    enteredNotice,
    flagNotice,
    noticeFor,
    ownSends,
    pauseNotice,
    planMinutes,
    recordNews,
    requestNotice,
    restNotice,
    type SentRecord,
    shotNotice,
    shouldShowSystem,
    trapNotice,
    VIBRATIONS,
} from "@/lib/share/notify";

const source = readFileSync("public/push-sw.js", "utf-8");

/** The worker's script with a stand-in for what a browser gives it. */
const load = (globals: Record<string, unknown> = {}) => {
    const names = ["self", "caches", "fetch", "setTimeout"];
    const self = { addEventListener() {}, ...(globals.self as object) };
    return new Function(
        ...names,
        `${source}\nreturn { newsFrom, showPush, kindFor };`,
    )(self, globals.caches, globals.fetch, globalThis.setTimeout) as {
        newsFrom: (
            records: unknown,
            ctx: unknown,
            now: number,
        ) => { title: string; body: string; tag: string }[];
        showPush: (data: unknown) => Promise<void>;
        kindFor: (tag: string) => string;
    };
};

const { newsFrom } = load();
const NOW = 1_000_000;
const theirs = (value: unknown) => ({ value, clientId: "them" });
const ctx = (role: "seeker" | "hider", more = {}) => ({
    role,
    clientId: "me",
    told: [],
    titles: { "1": "Radar 500 m, Gare Centrale" },
    numbers: { "1": 4 },
    minutes: { radius: 5 },
    ...more,
});
const radar = (data = {}) => ({
    id: "radius",
    key: 1,
    data: { radius: 500, unit: "meters", submittedAt: 900_000, ...data },
});
const reply = (patch: Partial<Reply> = {}): Reply => ({
    key: 1,
    outcome: "answered",
    at: 950_000,
    revealAt: 950_000,
    ...patch,
});
const words = (list: { title: string; body: string; tag: string }[]) =>
    list.map(({ title, body, tag }) => ({ title, body, tag }));
const app = (notice: { title: string; body: string; tag: string } | null) =>
    words([notice!]);

describe("the same words on the lock screen", () => {
    const label = "Radar 500 m, Gare Centrale";
    const base = { number: 4, label, answer: null, reply: undefined };

    it("for a new question", () => {
        const records = { "q:1": theirs(radar({ answered: false })) };
        const said = words(newsFrom(records, ctx("hider"), NOW));
        expect(said).toEqual(
            app(
                noticeFor("submitted", {
                    ...base,
                    hiding: true,
                    minutes: 5,
                    id: "submitted-1-900000",
                }),
            ),
        );
        expect(said[0].title).toBe("New question 4");
        expect(said[0].body).toBe(`${label}. 5 min to answer`);
        expect(newsFrom(records, ctx("seeker"), NOW)).toEqual([]);
    });

    it("for an answer, a veto and a photo", () => {
        const answered = radar({ answered: true, within: true });
        for (const given of [
            reply(),
            reply({ outcome: "veto" }),
            reply({ outcome: "cannot" }),
            reply({ outcome: "randomize" }),
        ]) {
            const records = {
                "q:1": theirs(answered),
                "q:reply-1": theirs(given),
            };
            expect(words(newsFrom(records, ctx("seeker"), NOW))).toEqual(
                app(
                    noticeFor("answered", {
                        ...base,
                        hiding: false,
                        answer: "Inside",
                        reply: given,
                        id: "answered-1-950000",
                    }),
                ),
            );
        }
    });

    it("never tells a held back answer early", () => {
        const held = reply({ revealAt: NOW + 1, label: "Inside" });
        const records = {
            "q:1": theirs(radar({ answered: false })),
            "q:reply-1": theirs(held),
        };
        expect(newsFrom(records, ctx("seeker"), NOW)).toEqual([]);
        expect(newsFrom(records, ctx("seeker"), NOW + 1)[0].title).toBe(
            "Question 4 answered: Inside",
        );
    });

    it("for a curse, with what to do", () => {
        const curse = { id: "a", name: "Fog", task: "Walk", at: NOW };
        const records = { "q:curse-a": theirs({ ...curse, until: null }) };
        expect(words(newsFrom(records, ctx("seeker"), NOW))).toEqual(
            app(curseNotice("played", "Fog", false, "Walk", "curse-a-played")),
        );
        expect(newsFrom(records, ctx("hider"), NOW)).toEqual([]);
    });

    it("for a Long Shot: the last minute, the guess and a wrong one", () => {
        const shot = { lat: 1, lng: 2, km: 3, guessMinutes: 5 };
        const guess = { id: "s", name: "Gare", lat: 1, lng: 2, at: NOW };
        const of = (at: number, more: object = {}) =>
            ({
                ...{ id: "a", name: "Shot", task: "Guess", at },
                until: at + 20 * 60_000,
                shot: { ...shot, freezeMinutes: 15, ...more },
            }) as any;
        const said = (role: "hider" | "seeker", curse: any) =>
            words(
                newsFrom({ "q:curse-a": theirs(curse) }, ctx(role), NOW),
            ).filter((x) => !x.tag.endsWith("-played"));
        const soon = of(NOW - 4.5 * 60_000);
        expect(said("seeker", soon)).toEqual(app(shotNotice(soon, false, NOW)));
        expect(said("seeker", soon)).toHaveLength(1);
        expect(said("hider", soon)).toEqual([]);
        const guessed = of(NOW - 60_000, { guess });
        expect(said("hider", guessed)).toEqual(
            app(shotNotice(guessed, true, NOW)),
        );
        const wrong = of(NOW - 60_000, { guess, verdict: "wrong" });
        expect(said("seeker", wrong)).toEqual(
            app(shotNotice(wrong, false, NOW)),
        );
        expect(said("hider", wrong)).toEqual([]);
    });

    it("for the Move card, not that the game goes on", () => {
        const pause = { from: NOW, to: NOW + 1_200_000, kind: "move" };
        const clock = {
            hidingFrom: NOW - 90 * 60_000,
            hidingMinutes: 30,
            foundAt: null,
            pauses: [pause],
        } as any;
        const said = newsFrom({ "q:game": theirs(clock) }, ctx("seeker"), NOW);
        expect(words(said)).toEqual(app(pauseNotice(clock, NOW)));
        expect(said[0].title).toBe("The hiders move to another zone");
    });

    it("for requests, traps and the clock, as the app has them", () => {
        const request = (patch: object) =>
            ({
                id: "zone-1",
                type: "zone",
                label: "Change hiding zone",
                by: "hiders",
                at: NOW,
                state: "open",
                ...patch,
            }) as Request;
        const trap: Trap = {
            id: "t",
            station: { id: "s", name: "Hamm", lat: 0, lng: 0 },
            at: NOW,
            minutes: 5,
            growMinutes: 1,
            growEvery: 10,
        };
        const cases = [
            request({}),
            request({ type: "setup", label: "Game area: City" }),
            request({ by: "seekers", state: "declined" }),
            request({ card: "move", state: "agreed" }),
            trap,
            { ...trap, sprungAt: NOW, gained: 7 },
        ].map((value) => ({
            ["type" in value ? "q:request-1" : "q:trap-t"]: theirs(value),
        }));
        cases.push({
            "q:game": theirs({
                hidingFrom: NOW,
                hidingMinutes: 30,
                foundAt: null,
            }),
        });
        const paused = (pause: object) => ({
            "q:game": theirs({
                hidingFrom: 0,
                hidingMinutes: 30,
                foundAt: null,
                pauses: [{ from: NOW - 1000, to: null, by: "Ann", ...pause }],
            }),
        });
        cases.push(
            paused({}),
            paused({ kind: "rest" }),
            paused({ to: NOW }),
            { "q:cut-9": theirs({ id: 9, at: NOW, by: "Ann" }) },
            ...["hiders", "seekers"].map((side) => ({
                "q:flag-resume-3": theirs({
                    id: "resume-3",
                    side,
                    by: "Ann",
                    at: NOW,
                    title: "Hiding clock resumed",
                    all: true,
                }),
            })),
            { "q:cut-9": theirs({ id: 9, at: NOW, by: "Ann", to: NOW + 9 }) },
            { "q:cut-9": theirs({ id: NOW + 9, at: NOW, by: "" }) },
        );
        for (const records of cases) {
            for (const role of ["seeker", "hider"] as const) {
                const own = recordNews(records, {
                    role,
                    clientId: "me",
                    now: NOW,
                });
                expect(words(newsFrom(records, ctx(role), NOW))).toEqual(
                    words(own),
                );
            }
        }
    });

    it("before a planned rest starts and ends", () => {
        const game = {
            hidingFrom: 0,
            hidingMinutes: 30,
            foundAt: null,
            pauses: [],
        };
        const records = { "q:game": theirs(game) };
        const MIN = 60_000;
        for (const [from, to, what, minutes] of [
            [NOW + 5 * MIN, NOW + 50 * MIN, "start", 5],
            [NOW - 50 * MIN, NOW + MIN, "end", 1],
        ] as const) {
            const rests = [{ from, to, id: from }];
            const at = what === "start" ? from : to;
            const said = newsFrom(records, ctx("seeker", { rests }), NOW);
            const id = `rest-${what}-${at}-${minutes}`;
            expect(words(said)).toEqual(
                app(restNotice({ id, what, minutes, at, until: to })),
            );
            // Left out by somebody while this phone was locked
            const cut = { id: from, at: from - 1, by: "" };
            const less = {
                ...records,
                [`q:cut-${from}`]: { value: cut, clientId: "me" },
            };
            const none = newsFrom(less, ctx("seeker", { rests }), NOW);
            expect(none.filter((x) => x.tag.includes("rest"))).toEqual([]);
        }
    });

    it("says nothing about the zone but that a change is asked", () => {
        const records = {
            "q:request-z": theirs({
                id: "z",
                type: "zone",
                label: "Somewhere",
                name: "Anna",
                by: "hiders",
                at: NOW,
                state: "open",
            }),
        };
        const [said] = newsFrom(records, ctx("seeker"), NOW);
        expect(`${said.title} ${said.body}`).toBe(
            "The hiders ask to change hiding place Agree or decline",
        );
    });

    it("does not say again what was said", () => {
        const records = { "q:1": theirs(radar({ answered: false })) };
        const told = ["jetlag-submitted-1-900000"];
        expect(newsFrom(records, ctx("hider", { told }), NOW)).toEqual([]);
    });
});

describe("an answer the seekers entered", () => {
    const entered = reply({ label: "Inside", entered: "Ben" });
    const records = { "q:entered-1": theirs(entered) };

    it("asks the hiders to confirm it, in the app and on the lock screen", () => {
        const own = recordNews(
            records,
            { role: "hider", clientId: "me", now: NOW },
            () => "Radar 500 m, Gare Centrale",
        );
        expect(own[0].title).toBe("Seekers entered an answer: Inside");
        expect(own[0].body).toBe(
            "Radar 500 m, Gare Centrale. Confirm or correct it",
        );
        expect(words(newsFrom(records, ctx("hider"), NOW))).toEqual(words(own));
    });

    it("tells the other seekers who entered it", () => {
        const said = words(newsFrom(records, ctx("seeker"), NOW));
        expect(said).toEqual(
            app(
                noticeFor("answered", {
                    hiding: false,
                    number: 4,
                    label: "Radar 500 m, Gare Centrale",
                    answer: "Inside",
                    reply: entered,
                    id: "answered-1-950000",
                }),
            ),
        );
        expect(said[0].body).toContain("entered by Ben");
    });

    it("is quiet when confirmed and loud when corrected", () => {
        const seen = checkedEntries({ "q:entered-1": entered }, {}, NOW).next;
        const check = (label: string) =>
            checkedEntries({ "q:reply-1": reply({ label }) }, seen, NOW);
        expect(check("Inside").confirmed).toHaveLength(1);
        expect(check("Outside").corrected).toHaveLength(1);
        expect(check("Outside").next).toEqual({});
        const lock = (label: string) =>
            newsFrom(
                { "q:reply-1": theirs(reply({ label })) },
                ctx("seeker", { entered: seen }),
                NOW,
            )[0] as { title: string; important?: boolean };
        expect(lock("Inside")).toMatchObject({
            title: "Question 4 confirmed: Inside",
            important: false,
        });
        expect(lock("Outside").title).toBe("Question 4 corrected: Outside");
    });

    it("is pushed to the hiders", () => {
        const record = { value: entered, clientId: "me" };
        const sent = ownSends(
            { "q:entered-1": { ...record, pending: true } },
            { "q:entered-1": record },
            { clientId: "me", role: "seeker", now: NOW },
            new Set(),
        );
        expect(sent).toEqual([{ to: "hider", from: "me" }]);
    });
});

describe("a push with the app closed", () => {
    const run = async (answer: (body: any) => Promise<unknown>) => {
        const key = await generateKey();
        const stored: Record<string, unknown> = {
            "push-role": "hider",
            "push-room": JSON.stringify({
                ...ctx("hider"),
                server: "https://x",
                room: "r",
                key: await exportKey(key),
                name: "presence",
            }),
        };
        const shown: { title: string; body: string }[] = [];
        const sent: any[] = [];
        const at = (url: URL) => url.pathname.slice(1);
        const { showPush } = load({
            self: {
                registration: {
                    scope: "https://app/",
                    getNotifications: async () => [],
                    showNotification: async (title: string, o: any) =>
                        void shown.push({ title, body: o.body }),
                },
                clients: { matchAll: async () => [] },
            },
            caches: {
                open: async () => ({
                    match: async (url: URL) =>
                        at(url) in stored
                            ? new Response(stored[at(url)] as string)
                            : undefined,
                    put: async (url: URL, r: Response) => {
                        stored[at(url)] = await r.text();
                    },
                }),
            },
            fetch: async (_: string, init: { body: string }) => {
                sent.push(JSON.parse(init.body));
                return answer(
                    await encryptJson(key, radar({ answered: false })),
                );
            },
        });
        await showPush(null);
        return { shown, sent };
    };

    it("reads the room without changing it, and says what happened", async () => {
        const { shown, sent } = await run(async (blob) => ({
            ok: true,
            json: async () => ({
                now: NOW,
                changes: [{ key: "q:1", clientId: "them", blob }],
            }),
        }));
        expect(shown).toEqual([
            {
                title: "New question 4",
                body: "Radar 500 m, Gare Centrale. 5 min to answer",
            },
        ]);
        expect(sent).toEqual([
            { clientId: "me", name: "presence", since: 0, changes: [] },
        ]);
    });

    it("still shows something when the room can't be read", async () => {
        const { shown } = await run(async () => {
            throw new Error("offline");
        });
        expect(shown).toEqual([
            {
                title: "Hide and Seek",
                body: "New question or news from the seekers",
            },
        ]);
    });
});

describe("a thermometer turned down as too short", () => {
    const request: Request = {
        id: "back-1",
        type: "delete",
        back: true,
        short: 240,
        key: 1,
        label: "Thermometer 1 km",
        by: "hiders",
        at: NOW,
        state: "agreed",
    };
    const records = { "q:request-back-1": theirs(request) };

    it("reaches a seeker whose app is closed, as in the app", () => {
        const { title, body, tag, kind } = requestNotice(request);
        const news = newsFrom(records, ctx("seeker"), NOW);
        expect(news).toMatchObject([{ title, body, tag }]);
        expect(load().kindFor(news[0].tag)).toBe(kind);
    });

    it("is no news for another hider", () => {
        expect(newsFrom(records, ctx("hider"), NOW)).toEqual([]);
    });
});

describe("sound and vibration", () => {
    const base = {
        number: 4,
        label: "Radar",
        answer: null,
        reply: undefined,
    };
    const trap = {
        id: "t",
        station: { id: "s", name: "Hamm", lat: 0, lng: 0 },
        at: 0,
        minutes: 5,
        growMinutes: 1,
        growEvery: 10,
    };

    it("tells by its kind what happened", () => {
        const hiding = { ...base, hiding: true };
        const seeking = { ...base, hiding: false };
        expect(noticeFor("submitted", hiding)?.kind).toBe("question");
        expect(noticeFor("minute", hiding)?.kind).toBe("warning");
        expect(noticeFor("answered", seeking)?.kind).toBe("answer");
        expect(noticeFor("queued", seeking)?.kind).toBe("info");
        expect(correctionNotice(4, "Outside").kind).toBe("answer");
        expect(curseNotice("played", "Fog", false)?.kind).toBe("curse");
        expect(curseNotice("lifted", "Fog", false)?.kind).toBe("info");
        expect(trapNotice(trap, false).kind).toBe("curse");
        expect(enteredNotice(reply({ label: "Inside" }), "Radar").kind).toBe(
            "question",
        );
        const request = {
            id: "a",
            type: "zone" as const,
            label: "",
            by: "hiders" as const,
            at: 0,
            state: "open" as const,
        };
        expect(requestNotice(request).kind).toBe("question");
    });

    it("has the same rhythm in the app and in the service worker", () => {
        const { kindFor } = load();
        for (const notice of [
            trapNotice(trap, true),
            correctionNotice(4, "Outside", "Radar", "corrected-1-2-Outside"),
            enteredNotice(reply({ label: "Inside" }), "Radar"),
            curseNotice("lifted", "Fog", false, "", "curse-a-lifted")!,
            curseNotice("done", "Fog", true, "", "curse-a-done")!,
        ]) {
            expect(kindFor(notice.tag)).toBe(notice.kind);
        }
        for (const [kind, rhythm] of Object.entries(VIBRATIONS)) {
            expect(source).toContain(`${kind}: [${rhythm.join(", ")}]`);
        }
        expect(SOUNDS.info).toEqual([]);
        expect(SOUNDS.question.map(([hz]) => hz)).toEqual([784, 1047, 1319]);
    });

    it("plays only the more important of two at once, and each once", async () => {
        expect(strongest(["answer", "question", "info"])).toBe("question");
        expect(strongest(["curse", "warning"])).toBe("warning");
        expect(strongest([])).toBeNull();
        vi.useFakeTimers();
        const vibrate = vi.fn();
        vi.stubGlobal("navigator", { vibrate });
        signal("answer", "a");
        signal("question", "b");
        await vi.advanceTimersByTimeAsync(TOGETHER_MS);
        expect(vibrate.mock.calls).toEqual([[VIBRATIONS.question]]);
        signal("question", "b");
        await vi.advanceTimersByTimeAsync(TOGETHER_MS);
        expect(vibrate).toHaveBeenCalledTimes(1);
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it("saves the sound as a WAV", async () => {
        const file = wavOf(new Float32Array([0, 1, -1]), 44100);
        expect(file.size).toBe(50);
        expect((await file.text()).slice(0, 4)).toBe("RIFF");
    });
});

describe("when the app is not in use", () => {
    it("shows a system notice when the app is not in use", () => {
        expect(shouldShowSystem("on", true, false)).toBe(true);
        expect(shouldShowSystem("on", true, true)).toBe(false);
    });
});

describe("the last minute, with the app closed", () => {
    const me = { clientId: "me", now: NOW };
    const at = (deadline: number, mine = true) => [{ key: 1, deadline, mine }];
    const notice = { to: "hider", from: "me", id: "minute-1" };

    it("is left with the server by the asking phone, once", () => {
        const first = planMinutes({}, at(NOW + 300_000), me);
        expect(first.send).toEqual([{ ...notice, at: NOW + 240_000 }]);
        expect(planMinutes(first.next, at(NOW + 300_000), me).send).toEqual([]);
        expect(planMinutes({}, at(NOW + 300_000, false), me).send).toEqual([]);
    });

    it("follows the deadline and is called off", () => {
        const { next } = planMinutes({}, at(NOW + 300_000), me);
        expect(planMinutes(next, at(NOW + 400_000), me).send).toEqual([
            { ...notice, at: NOW + 340_000 },
        ]);
        // Paused, answered, taken back or deleted
        for (const open of [at(Infinity), []]) {
            expect(planMinutes(next, open, me)).toEqual({
                next: {},
                send: [{ ...notice, cancel: true }],
            });
        }
    });

    it("has its words in the service worker", () => {
        const records = {
            "q:1": theirs(radar({ answered: false, submittedAt: NOW })),
        };
        const told = [`jetlag-submitted-1-${NOW}`];
        const due = NOW + 4 * 60_000 + 5;
        const said = newsFrom(records, ctx("hider", { told }), due);
        expect(said[0]).toMatchObject({
            title: "1 minute left: Question 4",
            tag: `jetlag-minute-1-${NOW}`,
        });
        const answered = {
            "q:1": theirs(radar({ answered: true, submittedAt: NOW })),
            "q:reply-1": { value: reply(), clientId: "me" },
        };
        expect(newsFrom(answered, ctx("hider", { told }), due)[0].title).toBe(
            "Question 4 is answered",
        );
    });
});

describe("pushes for requests and traps", () => {
    const mine = (value: unknown, pending?: boolean): SentRecord => ({
        value,
        clientId: "me",
        ...(pending && { pending: true }),
    });
    const to = (key: string, value: unknown, role: "seeker" | "hider") =>
        ownSends(
            { [key]: mine(value, true) },
            { [key]: mine(value) },
            { clientId: "me", role, now: NOW },
            new Set(),
        );

    it("tells the other side", () => {
        const open = { by: "hiders", state: "open", at: NOW };
        expect(to("q:request-a", open, "hider")[0].to).toBe("seeker");
        const agreed = { ...open, state: "agreed" };
        expect(to("q:request-a", agreed, "seeker")[0].to).toBe("hider");
        expect(to("q:request-a", agreed, "hider")).toEqual([]);
        expect(to("q:trap-t", { at: NOW }, "hider")[0].to).toBe("seeker");
        const sprung = { at: 0, sprungAt: NOW };
        expect(to("q:trap-t", sprung, "seeker")[0].to).toBe("hider");
    });

    it("keeps the delayed push of a held back answer", () => {
        const held = mine(reply({ revealAt: NOW + 5000 }));
        const trap = { at: NOW };
        const sent = ownSends(
            { "q:reply-1": held, "q:trap-t": mine(trap, true) },
            { "q:reply-1": held, "q:trap-t": mine(trap) },
            { clientId: "me", role: "hider", now: NOW },
            new Set(),
        );
        expect(sent.map((n) => [n.at, n.id])).toEqual([
            [undefined, undefined],
            [NOW + 5000, "reply-1"],
        ]);
    });
});

describe("what went against the app", () => {
    const flag = {
        id: "answer-1",
        side: "hiders" as const,
        by: "Hal",
        at: 990_000,
        title: "Answer chosen by hand",
        detail: "Not what the app worked out",
        key: 1,
    };
    const records = { "q:flag-answer-1": theirs(flag) };

    it("is told to the other side alone, in the same words", () => {
        const said = words(newsFrom(records, ctx("seeker"), NOW));
        expect(said).toEqual(
            app(flagNotice(flag, "Radar 500 m, Gare Centrale")),
        );
        expect(newsFrom(records, ctx("hider"), NOW)).toEqual([]);
        const inApp = (role: "seeker" | "hider") =>
            recordNews(records, { role, clientId: "me", now: NOW });
        expect(inApp("seeker")).toHaveLength(1);
        expect(inApp("hider")).toEqual([]);
    });

    it("says of a place that it is only somebody's word", () => {
        const place = {
            id: "place-7",
            side: "hiders" as const,
            by: "Hal",
            at: 990_000,
            title: "The hiders may be out of place",
            detail: "They may have left where they should be",
        };
        const said = flagNotice(place);
        expect(said.body).toBe(
            "They may have left where they should be, said by Hal",
        );
        const sent = { "q:flag-place-7": theirs(place) };
        expect(words(newsFrom(sent, ctx("seeker"), NOW))).toEqual(app(said));
    });

    it("waits for an answer which is held back", () => {
        const held = {
            "q:flag-answer-1": theirs({ ...flag, at: NOW + 60_000 }),
        };
        expect(newsFrom(held, ctx("seeker"), NOW)).toEqual([]);
        expect(
            recordNews(held, { role: "seeker", clientId: "me", now: NOW }),
        ).toEqual([]);
        const value = held["q:flag-answer-1"].value;
        const sent = (pending: unknown): Record<string, SentRecord> => ({
            "q:flag-answer-1": { value, clientId: "me", pending },
        });
        expect(
            ownSends(
                sent(1),
                sent(undefined),
                { clientId: "me", role: "hider", now: NOW },
                new Set(),
            ),
        ).toEqual([{ to: "seeker", from: "me", at: NOW + 60_000 }]);
    });
});

describe("my own change of a record from another phone", () => {
    const curse = { id: "a", name: "Water Weight", at: 0 };
    const failed = { at: NOW, side: "seekers", by: "Ann", minutes: 30 };
    const news = (record: {
        value: unknown;
        clientId: string;
        pending?: { base?: unknown };
    }) =>
        recordNews(
            { "q:curse-a": record },
            { role: "seeker", clientId: "me", now: NOW },
        );

    it("is no news to me, sent or not", () => {
        const value = { ...curse, failed };
        expect(
            news({ value, clientId: "other", pending: { base: curse } }),
        ).toEqual([]);
        expect(news({ value, clientId: "other", pending: {} })).toEqual([]);
        expect(news({ value, clientId: "me" })).toEqual([]);
        expect(news({ value, clientId: "other" })).toHaveLength(1);
    });

    it("does not hide what the other phone said", () => {
        const base = { ...curse, failed };
        const value = { ...base, doneAt: NOW };
        expect(
            news({ value, clientId: "other", pending: { base } }),
        ).toHaveLength(1);
    });
});

describe("a regional question", () => {
    it("is called by its name", () => {
        const at = { lat: 47.6, lng: 9.2, submittedAt: 900_000 };
        const news = newsFrom(
            {
                "q:2": theirs({
                    id: "matching",
                    key: 2,
                    data: {
                        ...at,
                        answered: false,
                        type: "local",
                        local: "lc-castle",
                    },
                }),
            },
            ctx("hider", { names: { "matching:local:lc-castle": "Castle" } }),
            NOW,
        );
        expect(JSON.stringify(news)).toContain("Matching: Castle");
    });
});
