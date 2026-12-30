import type { WritableAtom } from "nanostores";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CastConfirm } from "@/components/curses/CastConfirm";
import { Compose, PlayCurse } from "@/components/curses/PlayCurse";
import {
    castCost,
    type CastFacts,
    costKind,
    isDiscard,
} from "@/lib/game/castCost";
import { CURSES, draftOf } from "@/lib/game/curses";
import { SPECS } from "@/lib/game/curseSpecs";
import { records as stored, second } from "@/lib/game/ledger";
import { hider } from "@/lib/hider";
import { type Player, players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";

const records = stored as WritableAtom<Record<string, unknown>>;
records.listen(() => {});

const NOW = 50_000_000;
const ME = { lat: 49.6, lng: 6.1 };
const KM = 1 / 111.195;
/** So many kilometres north of the hiders. */
const north = (km: number) => ({ lat: ME.lat + km * KM, lng: ME.lng });

const seeker = (km: number | null, more: object = {}, age = 0): Player =>
    ({
        clientId: `s${km}`,
        name: `S${km}`,
        role: "seeker",
        isMe: false,
        ...(km !== null && { location: { ...north(km), at: NOW - age } }),
        ...more,
    }) as Player;

const facts = (more: Partial<CastFacts> = {}): CastFacts => ({
    size: "medium",
    now: NOW,
    me: {
        station: { id: "1", name: "Gare", ...ME },
        spot: { ...ME, updatedAt: NOW },
        endgame: "auto",
        endgameSpans: [],
    },
    hidden: false,
    players: [],
    lastAsk: null,
    radius: 500,
    stations: null,
    airports: null,
    ...more,
});
const of = (card: string, more: Partial<CastFacts> = {}) =>
    castCost(card, facts(more))!;

it("knows every cost which is paid from the hand", () => {
    const paid = CURSES.filter(
        (c) =>
            // It lowers how many they can hold, and takes none away
            c.id !== "pocketwatch" &&
            /card|bonus|power-?up|hand\b|Veto/i.test(c.cost),
    );
    expect(paid.length).toBeGreaterThan(20);
    for (const { id } of paid) expect(isDiscard(of(id))).toBe(true);
});

it("tells what is paid from what only follows or must be true", () => {
    const by = (kind: string) =>
        CURSES.filter((c) => costKind(of(c.id)) === kind).map((c) => c.id);
    expect(by("effect")).toEqual([
        "impressionable-consumer",
        "empty-mind",
        "gilded-inquiry",
        "tiny-home",
    ]);
    expect(by("condition")).toEqual(
        expect.arrayContaining(["long-shot", "queue", "u-turn", "rewind"]),
    );
    expect(by("deed")).toEqual(
        expect.arrayContaining(["luxury-car", "cairn", "strider"]),
    );
    expect(by("deed").filter((id) => /seek/i.test(of(id).text))).toEqual([
        "sniper",
    ]);
});

describe("a cost by distance", () => {
    it("is met or not by where the seekers are", () => {
        expect(of("bridge-troll", { players: [seeker(12)] })).toEqual({
            text: "Seekers at least 10 km from you",
            status: "met",
        });
        expect(of("bridge-troll", { players: [seeker(6.2)] })).toMatchObject({
            status: "unmet",
            reason: "Seekers are 6.2 km away, must be 10 km",
        });
        expect(
            of("bridge-troll", { size: "small", players: [seeker(6.2)] })
                .status,
        ).toBe("met");
    });

    it("holds for all seekers, if they are apart", () => {
        expect(
            of("bridge-troll", { players: [seeker(12), seeker(5)] }),
        ).toMatchObject({
            status: "unmet",
            reason: "S5 is 5 km away, must be 10 km",
        });
    });

    it("is unknown without a fresh location of every seeker", () => {
        const old = seeker(5, {}, 6 * 60_000);
        const status = (list: Player[], more = {}) =>
            of("bridge-troll", { players: list, ...more }).status;
        expect(status([])).toBe("unknown");
        expect(status([seeker(null)])).toBe("unknown");
        expect(status([old])).toBe("unknown");
        expect(status([seeker(12), old])).toBe("unknown");
        expect(status([seeker(12), seeker(null)])).toBe("unknown");
        // One who is too near settles it
        expect(status([seeker(4), old])).toBe("unmet");
        expect(status([seeker(4)], { hidden: true })).toBe("unknown");
        expect(
            status([seeker(4)], {
                me: { ...facts().me, spot: null, station: null },
            }),
        ).toBe("unknown");
    });

    it("is checked for every card with one", () => {
        for (const [card, { far }] of Object.entries(SPECS)) {
            if (!far) continue;
            const near = of(card, { players: [seeker(1)] });
            expect([card, near.status]).toEqual([card, "unmet"]);
        }
    });

    it("lets the Long Shot be for one of them", () => {
        const status = (...km: number[]) =>
            of("long-shot", { players: km.map((x) => seeker(x)) }).status;
        expect(status(7)).toBe("met");
        expect(status(9)).toBe("unmet");
        expect(status(7, 9)).toBe("unknown");
        expect(of("long-shot", { chosen: true }).status).toBe("met");
        // Open, and the circle does not hold or nobody knows
        expect(of("long-shot", { chosen: false }).status).toBe("unmet");
        expect(
            of("mediocre-travel-agent", { chosen: true, problem: "Too far" }),
        ).toMatchObject({ status: "unmet", reason: "Too far" });
    });
});

describe("other costs", () => {
    it("stations and airports", () => {
        const list = [seeker(10)];
        const near = { players: list, stations: [north(0), north(10.2)] };
        expect(of("hide-and-seek-ception", near)).toMatchObject({
            status: "unmet",
            reason: "Seekers are 200 m from a station, must be 300 m",
        });
        expect(of("quill", near).status).toBe("unknown");
        expect(of("quill", { players: list }).status).toBe("unknown");
        const air = (km: number) =>
            of("planespotter", { players: list, airports: [north(km)] }).status;
        expect(air(20)).toBe("met");
        expect(air(40)).toBe("unmet");
        expect(of("planespotter", { players: list }).status).toBe("unknown");
    });

    it("the die", () => {
        const status = (works?: boolean | null) =>
            of("gambler-s-feet", { works }).status;
        expect(status()).toBe("unknown");
        expect(status(null)).toBe("unmet");
        expect(status(false)).toBe("unmet");
        expect(status(true)).toBe("met");
    });

    it("the clock", () => {
        const strider = (seconds: number, running = false) =>
            of("strider", { watch: { seconds, running } });
        expect(of("strider").status).toBe("unknown");
        expect(strider(0).status).toBe("unmet");
        expect(strider(725, true).reason).toBe("The clock ran 12 of 30 min");
        expect(strider(1800).status).toBe("met");
        const bird = (seconds: string) =>
            of("bird-guide", {
                watch: { seconds: 0, running: false },
                values: { seconds },
            }).status;
        expect(bird("")).toBe("unmet");
        expect(bird("40")).toBe("met");
        const maze = (running: boolean) =>
            of("labyrinth", { watch: { seconds: 60, running } }).status;
        expect(maze(true)).toBe("unmet");
        expect(maze(false)).toBe("unknown");
    });

    it("the last question and the halved zone", () => {
        const me = { ...facts().me, endgameSpans: [{ from: 100, to: 200 }] };
        const rewind = (lastAsk: number | null) =>
            of("rewind", {
                me: me as CastFacts["me"],
                lastAsk,
                players: [seeker(1)],
            }).status;
        expect(rewind(null)).toBe("unmet");
        expect(rewind(150)).toBe("met");
        expect(rewind(250)).toBe("unmet");
        const home = (km: number, hidden = false) =>
            of("tiny-home", { me: { ...me, spot: north(km) } as any, hidden })
                .status;
        expect(home(0.2)).toBe("met");
        expect(home(0.3)).toBe("unmet");
        expect(home(0.3, true)).toBe("unknown");
    });

    it("does not guess about cards and photos", () => {
        const players = [seeker(1)];
        const rest = CURSES.filter((c) => /^(Discard|Photo)/.test(c.cost));
        expect(rest.length).toBeGreaterThan(20);
        for (const { id } of rest) {
            expect(of(id, { players }).status).toBe("unknown");
        }
        expect(castCost(undefined, facts())).toBeNull();
        expect(castCost("no such card", facts())).toBeNull();
    });
});

describe("on the screen", () => {
    beforeEach(() => {
        vi.spyOn(Date, "now").mockReturnValue(NOW);
        second.set(NOW);
        room.set({ state: { records: {} } } as any);
        records.set({});
        hider.set({ ...hider.get(), ...facts().me, enabled: true });
        players.set([seeker(6)]);
    });
    afterEach(() => room.set(null));
    const compose = (id: string) =>
        renderToStaticMarkup(
            createElement(Compose, {
                draft: draftOf(CURSES.find((c) => c.id === id)!, "medium"),
                onBack: () => {},
                onSent: () => {},
                hide: () => {},
            }),
        );
    const sendButton = (html: string) =>
        html.match(
            /<button[^>]*>(?:<svg(?:(?!<button).)*?<\/svg>)?Send[^<]*/,
        )![0];

    it("marks what is not met, but it can be sent", () => {
        const html = compose("bridge-troll");
        expect(html).toContain("Not met: Seekers are 6 km away, must be 10 km");
        expect(sendButton(html)).toContain("Send anyway");
        // It must not look switched off
        expect(sendButton(html)).not.toMatch(/disabled=|dashed|text-muted/);
        expect(sendButton(compose("oracle"))).not.toContain("anyway");
    });

    it("sends nothing without a room", () => {
        room.set(null);
        records.set({});
        for (const { id } of CURSES) {
            const html = compose(id);
            expect(html, id).toMatch(/Play (it|anyway…|now)</);
            expect(html, id).not.toMatch(/>Send( anyway…| without photo)?</);
        }
    });

    it("refuses no card at all, whatever is missing", () => {
        for (const { id } of CURSES) {
            const button = sendButton(compose(id));
            expect([id, button.includes("disabled=")]).toEqual([id, false]);
        }
        for (const id of [
            "mediocre-travel-agent",
            "drained-brain",
            "long-shot",
        ]) {
            expect(sendButton(compose(id))).toContain("Send anyway");
        }
    });

    it("says why on the list", () => {
        const html = renderToStaticMarkup(
            createElement(PlayCurse, { onClose: () => {} }),
        );
        expect(html).toContain("Seekers are 6 km away, must be 10 km");
    });

    it("asks before sending", () => {
        vi.stubGlobal("document", { activeElement: null });
        const ask = (status: "met" | "unmet", text = "Pay it") =>
            renderToStaticMarkup(
                createElement(CastConfirm, {
                    cost: { text, status, reason: "Too near" },
                    disabled: false,
                    onBack: () => {},
                    onSend: () => {},
                }),
            );
        expect(ask("met")).toMatch(
            /Did you do this\?.*Pay it.*Back.*Yes, done/,
        );
        expect(ask("met")).not.toContain("Too near");
        expect(ask("met", "Discard a time bonus")).toMatch(
            /Have you discarded\?.*Casting cost.*Discard a time bonus.*Yes, discarded/,
        );
        expect(ask("met", "Their next question is free")).toMatch(
            /Are you aware.*this follows.*Yes, I know/,
        );
        expect(ask("unmet")).toMatch(/Cost not met.*Too near.*Send anyway/);
        vi.unstubAllGlobals();
    });
});
