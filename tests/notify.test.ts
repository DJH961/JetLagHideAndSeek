import { describe, expect, it } from "vitest";

import type { Ask, Reply } from "@/lib/game/model";
import {
    correctedAnswers,
    correctionNotice,
    curseNotice,
    eventId,
    isStale,
    minuteWarnings,
    type NoticeContext,
    noticeFor,
    ownSends,
    revealedNews,
    type SentRecord,
    shouldShowSystem,
} from "@/lib/share/notify";

const context = (patch: Partial<NoticeContext> = {}): NoticeContext => ({
    hiding: false,
    number: 4,
    label: "Radar 2 km",
    answer: "Inside",
    reply: undefined,
    ...patch,
});
const ask: Ask = {
    key: 1,
    type: "radius",
    subject: "radius:2",
    label: "Radar 2 km",
    at: 1000,
    minutes: 5,
    cost: 1,
};
const reply = (patch: Partial<Reply> = {}): Reply => ({
    key: 1,
    outcome: "answered",
    at: 2000,
    revealAt: 2000,
    ...patch,
});

describe("who is told", () => {
    it("tells hiders of questions and seekers of answers only", () => {
        const hiding = context({ hiding: true });
        expect(noticeFor("submitted", hiding)?.body).toBe("Radar 2 km");
        expect(noticeFor("answered", hiding)).toBeNull();
        expect(noticeFor("queued", hiding)).toBeNull();
        expect(noticeFor("submitted", context())).toBeNull();
        expect(noticeFor("minute", context())).toBeNull();
    });

    it("says the question and the answer on the lock screen", () => {
        const found = noticeFor("answered", context())!;
        expect(found.title).toBe("Question 4 answered: Inside");
        expect(found.body).toBe("Radar 2 km");
        const veto = context({ reply: reply({ outcome: "veto" }) });
        expect(noticeFor("answered", veto)?.title).toBe("Question 4 vetoed");
    });

    it("shows system notices only when on and hidden", () => {
        expect(shouldShowSystem("on", false)).toBe(true);
        expect(shouldShowSystem("on", true)).toBe(false);
        expect(shouldShowSystem("off", false)).toBe(false);
        expect(shouldShowSystem("blocked", false)).toBe(false);
    });

    it("does not tell old news or the same twice", () => {
        expect(isStale("submitted", ask, reply(), 3000)).toBe(true);
        expect(isStale("submitted", ask, undefined, 3000)).toBe(false);
        expect(isStale("answered", ask, reply(), 20 * 60_000)).toBe(true);
        const event = { type: "answered", key: 1 } as const;
        expect(eventId(event, ask, reply())).toBe(eventId(event, ask, reply()));
        expect(eventId(event, ask, reply({ at: 9 }))).not.toBe(
            eventId(event, ask, reply()),
        );
    });

    it("waits for a held back reply", () => {
        const seen = new Set<string>();
        const held = [reply({ revealAt: 9000 })];
        expect(revealedNews(held, seen, 8999)).toEqual([]);
        expect(revealedNews(held, seen, 9000)).toEqual(held);
        expect(revealedNews(held, seen, 9500)).toEqual([]);
    });

    it("warns once, in the last minute of an open question", () => {
        const warned = new Set<string>();
        const due = (now: number, replies: Reply[] = []) =>
            minuteWarnings([ask], replies, null, now, warned).length;
        const deadline = ask.at + 5 * 60_000;
        expect(due(deadline - 61_000)).toBe(0);
        expect(due(deadline - 30_000, [reply()])).toBe(0);
        expect(due(deadline - 60_000)).toBe(1);
        expect(due(deadline - 30_000)).toBe(0);
    });
});

describe("what a phone tells the server", () => {
    const mine = (value: unknown, pending = false): SentRecord => ({
        value,
        clientId: "me",
        ...(pending ? { pending: {} } : {}),
    });
    const send = (
        key: string,
        value: unknown,
        role: "seeker" | "hider",
        told = new Set<string>(),
        clientId = "me",
    ) =>
        ownSends(
            { [key]: mine(value, true) },
            { [key]: mine(value) },
            { clientId, role, now: 5000 },
            told,
        );
    const question = (answered: boolean) => ({
        data: { answered, submittedAt: 1 },
    });

    it("tells the other side, once, when the server has it", () => {
        const told = new Set<string>();
        expect(send("q:0.5", question(false), "seeker", told)).toEqual([
            { to: "hider", from: "me" },
        ]);
        expect(send("q:0.5", question(false), "seeker", told)).toEqual([]);
        expect(send("q:0.5", question(true), "hider", told)).toEqual([
            { to: "seeker", from: "me" },
        ]);
        expect(send("q:ask-2", { at: 1 }, "seeker", told)).toEqual([
            { to: "hider", from: "me" },
        ]);
    });

    it("says nothing for drafts, the own side or records of others", () => {
        const draft = { data: { answered: false } };
        expect(send("q:0.5", draft, "seeker")).toEqual([]);
        expect(send("q:0.5", question(true), "seeker")).toEqual([]);
        expect(send("q:reply-2", reply(), "seeker")).toEqual([]);
        expect(send("q:queue", { key: 1 }, "seeker")).toEqual([]);
        expect(send("q:ask-2", { at: 1 }, "seeker", new Set(), "x")).toEqual(
            [],
        );
    });

    it("delays a held back reply and cancels a withdrawn one", () => {
        const told = new Set<string>();
        const held = reply({ revealAt: 9000 });
        const toSeekers = (value: unknown) =>
            send("q:reply-1", value, "hider", told).filter(
                (n) => n.to === "seeker",
            );
        const waiting = { to: "seeker", from: "me", id: "reply-1" };
        expect(toSeekers(held)).toEqual([{ ...waiting, at: 9000 }]);
        // Cards confirmed: the same reply
        const drawn = { ...held, drawnAt: 1 };
        expect(toSeekers(drawn)).toEqual([]);
        expect(toSeekers(null)).toEqual([{ ...waiting, cancel: true }]);
    });

    it("does not tell of an answer the reply has told", () => {
        const after = {
            "q:5": mine(question(true)),
            "q:reply-5": mine(reply()),
        };
        const before = { ...after, "q:5": mine(question(true), true) };
        const context = { clientId: "me", role: "hider", now: 0 } as const;
        expect(ownSends(before, after, context, new Set())).toEqual([]);
    });
});

describe("curses and thermometers", () => {
    it("tells the right side only", () => {
        expect(curseNotice("played", "Fog", false)?.title).toBe("Curse: Fog");
        expect(curseNotice("played", "Fog", true)).toBeNull();
        expect(curseNotice("done", "Fog", true)).not.toBeNull();
        expect(curseNotice("done", "Fog", false)).toBeNull();
        expect(
            noticeFor("travel", context({ hiding: true, label: "1 km" }))
                ?.toast,
        ).toBe("Thermometer started. At least 1 km");
        expect(noticeFor("travel", context({ hiding: false }))).toBeNull();
    });

    it("sends each on to the other side", () => {
        const sent = (value: unknown, pending?: boolean): SentRecord => ({
            value,
            clientId: "me",
            ...(pending && { pending: true }),
        });
        const to = (key: string, value: unknown, role: "seeker" | "hider") =>
            ownSends(
                { [key]: sent(value, true) },
                { [key]: sent(value) },
                { clientId: "me", role, now: 2000 },
                new Set(),
            ).map((n) => n.to);
        const curse = { id: "a", at: 1000 };
        expect(to("q:curse-a", curse, "hider")).toEqual(["seeker"]);
        expect(to("q:curse-a", { ...curse, doneAt: 1500 }, "seeker")).toEqual([
            "hider",
        ]);
        expect(to("q:curse-a", { ...curse, liftedAt: 1500 }, "hider")).toEqual([
            "seeker",
        ]);
        expect(to("q:travel-1", { at: 1000 }, "seeker")).toEqual(["hider"]);
    });
});

describe("a corrected answer", () => {
    const inside = reply({ label: "Inside" });
    const outside = { ...inside, label: "Outside" };

    it("is news once, and not when it is only seen first", () => {
        const first = correctedAnswers([inside], {}, 5000);
        expect(first.news).toEqual([]);
        const second = correctedAnswers([outside], first.next, 5000);
        expect(second.news).toEqual([outside]);
        expect(correctedAnswers([outside], second.next, 5000).news).toEqual([]);
        // Cards drawn: the same answer
        const drawn = { ...inside, drawnAt: 1 };
        expect(correctedAnswers([drawn], first.next, 5000).news).toEqual([]);
    });

    it("stays unknown while it is held back", () => {
        const held = { ...inside, revealAt: 9000 };
        const { next, news } = correctedAnswers([held], {}, 5000);
        expect([next, news]).toEqual([{}, []]);
        const changed = { ...held, label: "Outside" };
        expect(correctedAnswers([changed], next, 9500).news).toEqual([]);
    });

    it("says the new answer and the question", () => {
        const found = correctionNotice(4, "Outside", "Radar 2 km");
        expect(found.title).toBe("Question 4 corrected: Outside");
        expect(found.body).toBe("Radar 2 km");
    });

    it("tells phones with the app closed, too", () => {
        const told = new Set<string>();
        const send = (value: Reply) =>
            ownSends(
                { "q:reply-1": { value, clientId: "me", pending: true } },
                { "q:reply-1": { value, clientId: "me" } },
                { clientId: "me", role: "hider", now: 5000 },
                told,
            ).filter((n) => n.to === "seeker").length;
        expect(send(inside)).toBe(1);
        expect(send({ ...inside, drawnAt: 1 })).toBe(0);
        expect(send(outside)).toBe(1);
        expect(send(outside)).toBe(0);
    });
});
