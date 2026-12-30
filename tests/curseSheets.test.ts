// Draws the sheet of every curse for both sides, so that none breaks it.
import type { WritableAtom } from "nanostores";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AnswerFirst } from "@/components/curses/AnswerFirst";
import { CurseBanner, CursePopup } from "@/components/curses/Curses";
import { Compose, PlayCurse } from "@/components/curses/PlayCurse";
import { Powerups } from "@/components/curses/Powerups";
import {
    CURSES,
    draftOf,
    openedCurse,
    popups,
    taskText,
} from "@/lib/game/curses";
import { SPECS } from "@/lib/game/curseSpecs";
import { records as stored, second } from "@/lib/game/ledger";
import type { Curse } from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { room } from "@/lib/share/roomSession";

// Written straight, without a room; read from here on, so that it stays
const records = stored as WritableAtom<Record<string, unknown>>;
records.listen(() => {});

const NOW = 5_000_000;
const role = (enabled: boolean) => hider.set({ ...hider.get(), enabled });
const place = { name: "Park", lat: 49.6, lng: 6.1 };

const curseFor = (card: string, more: object = {}): Curse => {
    const found = CURSES.find((c) => c.id === card)!;
    const { minutes, ...draft } = draftOf(found, "medium");
    return {
        ...draft,
        id: "a",
        at: NOW - 60_000,
        until: minutes === null ? null : NOW + minutes * 60_000,
        ...more,
    } as Curse;
};
const show = (curse: Curse, hiding = false) => {
    role(hiding);
    records.set({ "q:curse-a": curse });
    openedCurse.set("a");
    return (
        renderToStaticMarkup(createElement(CurseBanner)) +
        renderToStaticMarkup(createElement(CursePopup))
    );
};

beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    second.set(NOW);
    records.set({});
    popups.set([]);
});

const closed: string[] = [];

describe("the sheet of a curse", () => {
    it.each(CURSES.map((c) => [c.name, c] as const))("%s", (_, card) => {
        const extra = {
            ...(card.id === "mediocre-travel-agent" && { place }),
            ...(card.id === "long-shot" && {
                shot: { ...place, km: 3, guessMinutes: 5, freezeMinutes: 9 },
            }),
            values: Object.fromEntries(
                (SPECS[card.id].give ?? []).map((f) => [f.id, "77"]),
            ),
        };
        for (const hiding of [false, true]) {
            const html = show(curseFor(card.id, extra), hiding);
            if (!html.includes("<dialog")) {
                closed.push(card.id);
                continue;
            }
            expect(html).toContain("Rules in detail");
            if (SPECS[card.id].give) expect(html).toContain("77");
        }
    });

    it("is there for all of them", () => {
        expect([...new Set(closed)]).toEqual([]);
    });

    it("lets the hiders fill in what the card asks for", () => {
        role(true);
        records.set({});
        for (const card of CURSES) {
            const html = renderToStaticMarkup(
                createElement(Compose, {
                    draft: draftOf(card, "medium"),
                    onBack: () => {},
                    onSent: () => {},
                    hide: () => {},
                }),
            );
            const spec = SPECS[card.id];
            expect(html).toContain("Photo of card");
            expect(html).toContain("Casting cost");
            if (spec.subject) expect(html).toContain(spec.subject);
            for (const { label } of spec.give ?? []) {
                expect(html).toContain(label);
            }
            if (spec.cast) expect(html).toContain("Enter a real roll");
        }
    });

    it("puts the cost under the curse and its facts, as on the card", () => {
        role(true);
        records.set({});
        const compose = (draft: ReturnType<typeof draftOf>) =>
            renderToStaticMarkup(
                createElement(Compose, {
                    draft,
                    onBack: () => {},
                    onSent: () => {},
                    hide: () => {},
                }),
            );
        for (const card of CURSES) {
            const html = compose({
                ...draftOf(card, "medium"),
                task: "THE TASK",
            });
            const task = html.indexOf("THE TASK");
            const facts = html.search(/No questions|Questions allowed/);
            const cost = html.indexOf('aria-label="Casting cost"');
            expect(task).toBeGreaterThan(-1);
            expect(html.lastIndexOf("THE TASK")).toBe(task);
            // Long Shot says its time only after the guess
            if (card.id === "long-shot") expect(facts).toBe(-1);
            else expect(facts).toBeGreaterThan(task);
            expect(cost).toBeGreaterThan(Math.max(task, facts));
        }
        const own = compose({
            name: "Mine",
            task: "THE TASK",
            minutes: null,
            blocks: true,
        });
        expect(own).toContain("THE TASK</textarea>");
        expect(own).not.toContain("Casting cost");
    });

    it("tells seekers of a warning, but not which", () => {
        const curse = curseFor("long-shot");
        const note = "The hiders sent this despite a warning.";
        expect(show(curse)).not.toContain(note);
        expect(show({ ...curse, despite: true })).toContain(note);
        const why = "The seekers see that, but not why.";
        // Without a room there is nobody who sees it
        expect(show({ ...curse, despite: true }, true)).not.toContain(why);
        room.set({ state: { records: {} } } as any);
        expect(show({ ...curse, despite: true }, true)).toContain(why);
        room.set(null);
    });

    it("counts the photos of a holiday", () => {
        const ref = { id: "x", key: "k", width: 4, height: 3, at: NOW };
        const curse = curseFor("mediocre-travel-agent", { place });
        expect(show(curse)).toContain("Photos: 0 of 3");
        expect(show({ ...curse, shots: { x: ref } })).toContain(
            "Photos: 1 of 3",
        );
        expect(show({ ...curse, shots: { x: ref } }, true)).toContain("1 of 3");
    });

    it("says who is frozen after a wrong guess", () => {
        const shot = { ...place, km: 3, guessMinutes: 5, freezeMinutes: 9 };
        const guess = { ...place, name: "Gare", id: "1", at: NOW - 1000 };
        const curse = curseFor("long-shot", {
            until: NOW + 9 * 60_000,
            shot: { ...shot, guess, verdict: "wrong" },
        });
        expect(show(curse)).toContain("Stay where you are");
        expect(show(curse, true)).not.toContain("Stay where you are");
    });

    it("draws the answer, the list of cards and the powerups", () => {
        role(true);
        const close = () => {};
        const html = [
            createElement(AnswerFirst, { curse: curseFor("long-shot") }),
            createElement(PlayCurse, { onClose: close }),
            createElement(Powerups, { onClose: close }),
        ].map((element) => renderToStaticMarkup(element));
        expect(html[0]).toBe("");
        expect(html[1]).toContain("Play a curse");
        expect(html[2]).toContain("Move");
        expect(taskText("{1/2/3|1/2/3}", "small")).toBe("1");
    });
});
