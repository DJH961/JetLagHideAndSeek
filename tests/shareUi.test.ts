import { beforeEach, describe, expect, it } from "vitest";

import {
    buildCards,
    type Known,
    RANK,
    verdict,
} from "@/components/share/compare/model";
import { sentence } from "@/components/share/compare/words";
import { questions } from "@/lib/context";
import { INITIAL_HIDER } from "@/lib/hider";
import { checkedFor, compareQuestions } from "@/lib/share/compare";
import {
    addTheirs,
    decisions,
    keepMine,
    takeTheirs,
    undoDecision,
} from "@/lib/share/compareSession";
import {
    dismissIncoming,
    incoming,
    openFileText,
    openText,
} from "@/lib/share/incoming";
import { openLink, parseLink, setLinkBaseUrl } from "@/lib/share/links";
import { answerText, questionMessage, questionTitle } from "@/lib/share/send";
import { questionHash } from "@/maps/hiderAnswer";
import { questionSchema } from "@/maps/schema";

const radius = questionSchema.parse({
    id: "radius",
    key: 0.5,
    data: { lat: 49.6, lng: 6.1, radius: 2, unit: "kilometers" },
});

const hiderState = (hash: string) => ({
    ...INITIAL_HIDER,
    enabled: true,
    sent: {
        [radius.key]: {
            answerId: "yes",
            label: "Inside",
            basis: "station" as const,
            at: 0,
            questionHash: hash,
        },
    },
});

beforeEach(() => {
    setLinkBaseUrl("https://example.test/app/");
    dismissIncoming();
});

describe("sending a question", () => {
    it("names it", () => {
        expect(questionTitle(radius)).toBe("Radar 2 km");
        expect(answerText(radius)).toBe("Inside");
    });

    it("sends the hider's answer, unless the question changed since", async () => {
        const answered = await questionMessage(
            radius,
            hiderState(questionHash(radius)),
        );
        expect(answered.text).toBe("Radar 2 km: Inside");
        expect(await openLink(parseLink(answered.url)!)).toMatchObject({
            kind: "answer",
            questionKey: radius.key,
            answerId: "yes",
        });

        const stale = await questionMessage(radius, hiderState("old"));
        expect(stale.url).toContain("#q=");
    });
});

describe("opening a link", () => {
    it("finds the link in pasted text", async () => {
        const { url } = await questionMessage(radius, INITIAL_HIDER);
        openText(`Radar 2 km\n${url} `);
        await expect.poll(() => incoming.get()?.status).toBe("ready");
    });

    it("explains unusable text and files", () => {
        openText("hello");
        expect(incoming.get()).toMatchObject({ status: "error" });
        openFileText("{}");
        expect(incoming.get()).toMatchObject({ status: "error" });
    });

    it("explains a damaged link", async () => {
        openText("https://example.test/#q=AAAA");
        await expect.poll(() => incoming.get()?.status).toBe("error");
    });
});

describe("the comparison view", () => {
    const at = (key: number, data: Record<string, unknown> = {}) =>
        questionSchema.parse({
            id: "radius",
            key,
            data: {
                lat: 49.6,
                lng: 6.1,
                radius: 2,
                unit: "kilometers",
                ...data,
            },
        });
    const mine = [at(1), at(2, { radius: 5 }), at(3, { radius: 9 })];
    const theirs = [
        at(1, { lng: 6.1001 }),
        at(2, { radius: 5, within: false }),
        at(4, { radius: 15 }),
    ];
    const list = compareQuestions(mine, theirs);
    const pin = list.different.find((p) => p.mine.key === 1)!;
    const effect = {
        size: "none" as const,
        before: 0.5,
        after: 0.5,
        lost: 0,
        gained: 0,
        removed: null,
        added: null,
    };
    const known: Known = {
        checks: {
            1: {
                for: checkedFor(pin),
                check: { status: "same", warning: null, note: null },
            },
        },
        effects: { 1: effect },
        effectsFor: { 1: checkedFor(pin) },
        failed: false,
    };
    const top = (cards = buildCards(list, known)) =>
        verdict({
            cards,
            decisions: decisions.get(),
            loading: false,
            gameAreaDiffers: false,
        }).text;

    beforeEach(() => decisions.set({}));

    it("puts the important first and tiny pin moves last", () => {
        const cards = buildCards(list, known);
        expect(cards.map((c) => c.kind)).toEqual([
            "answer",
            "theirs",
            "mine",
            "minor",
        ]);
        expect(cards.map((c) => sentence(c, "meters"))).toEqual([
            "You say Inside, they say Outside.",
            "They asked this, you don't have it.",
            "You asked this, they don't have it.",
            "Your pins are 7 m apart. Nothing important changes.",
        ]);
    });

    it("counts down as choices are made", () => {
        const cards = buildCards(list, known);
        expect(top()).toBe("3 things to sort out.");
        for (const card of cards.slice(0, 2)) {
            keepMine(card.id, card.sig, card.rank);
        }
        expect(top()).toBe("1 thing to sort out.");
        keepMine(cards[2].id, cards[2].sig, cards[2].rank);
        expect(top()).toBe("Small differences, nothing important.");
        keepMine(cards[3].id, cards[3].sig, cards[3].rank);
        expect(top()).toBe("All sorted.");
    });

    it("never calls a pin harmless before it is checked", () => {
        const unknown = { ...known, checks: {} };
        const cards = buildCards(
            { ...list, different: [pin], onlyMine: [], onlyTheirs: [] },
            unknown,
        );
        expect(cards[0]).toMatchObject({ kind: "pin", pending: true });
        expect(top(cards)).toBe("Checking the differences…");
        expect(top([])).toBe("Your maps match.");
    });

    it("takes and adds their questions, and undoes it", () => {
        questions.set(mine);
        takeTheirs([pin], RANK.minor);
        addTheirs(theirs[2], RANK.theirs);
        expect(questions.get().map((q) => q.key)).toEqual([1, 2, 3, 4]);
        expect((questions.get()[0].data as any).lng).toBe(6.1001);
        undoDecision("m1");
        undoDecision("t4");
        expect(questions.get().map((q) => q.key)).toEqual([1, 2, 3]);
        expect((questions.get()[0].data as any).lng).toBe(6.1);
        expect(decisions.get()).toEqual({});
    });
});
