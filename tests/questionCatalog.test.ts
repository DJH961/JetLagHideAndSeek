import * as turf from "@turf/turf";
import { describe, expect, it } from "vitest";

import { type Edition, edition } from "@/lib/edition";
import {
    type Asked,
    catalog,
    drawRandom,
    type Entry,
    listQuestions,
    openFirst,
    stateOf,
    stateText,
} from "@/lib/game/catalog";
import type { Ask, Reply } from "@/lib/game/model";
import { subjectOf } from "@/lib/game/rules";
import { questionSchema } from "@/maps/schema";

const here = { lat: 49.61, lng: 6.13 };

/** The data a new question of this entry gets. */
const real = (entry: Entry) => {
    const { type, value, level, distance } = entry;
    let data: Record<string, unknown> = here;
    if (type === "radius") {
        data = { ...here, radius: distance!.value, unit: distance!.unit };
    } else if (type === "thermometer") {
        const [lngB, latB] = turf.destination(
            [here.lng, here.lat],
            distance!.value,
            90,
            { units: distance!.unit },
        ).geometry.coordinates;
        data = { latA: here.lat, lngA: here.lng, latB, lngB };
    } else if (type === "tentacles") {
        data = {
            ...here,
            locationType: value,
            radius: distance!.value,
            unit: distance!.unit,
        };
    } else {
        data = {
            ...here,
            type: value,
            ...(level && { cat: { adminLevel: level } }),
        };
    }
    return questionSchema.parse({ id: type, key: 0.5, data });
};

const ask = (key: number, subject: string): Ask => ({
    key,
    type: "radius",
    subject,
    label: subject,
    at: 1,
    minutes: 5,
    cost: 1,
});
const reply = (
    key: number,
    outcome: Reply["outcome"],
    revealAt = 2,
): Reply => ({
    key,
    outcome,
    at: 2,
    revealAt,
});
const game = (patch: Partial<Asked> = {}): Asked => ({
    asks: [],
    replies: [],
    rules: { veto: "block" },
    now: 100,
    ...patch,
});

describe("catalogue", () => {
    it.each<Edition>(["metric", "imperial"])(
        "has the subjects of real questions (%s)",
        (chosen) => {
            edition.set(chosen);
            const entries = catalog(chosen, "large", here).filter(
                (x) => x.type !== "photo",
            );
            for (const entry of entries) {
                expect(subjectOf(real(entry))).toBe(entry.subject);
            }
            expect(new Set(entries.map((x) => x.subject)).size).toBe(
                entries.length,
            );
        },
    );

    it("leaves tentacles out of small games", () => {
        const types = (size: "small" | "medium") =>
            catalog("metric", size, here).map((x) => x.type);
        expect(types("small")).not.toContain("tentacles");
        expect(types("medium")).toContain("tentacles");
        expect(types("small")).toContain("photo");
    });
});

describe("state", () => {
    const asks = [ask(1, "radius:1kilometers")];

    it("costs more once asked", () => {
        const state = stateOf("radius:1kilometers", game({ asks }));
        expect(state).toMatchObject({ status: "asked", cost: 2 });
        expect(stateText(state)).toBe("Asked, again costs 2x");
    });

    it("follows the house rule for a veto", () => {
        const replies = [reply(1, "veto")];
        const blocked = stateOf("radius:1kilometers", game({ asks, replies }));
        expect(blocked).toMatchObject({ status: "vetoed", blocked: true });
        const again = stateOf(
            "radius:1kilometers",
            game({ asks, replies, rules: { veto: "again" } }),
        );
        expect(again).toMatchObject({ status: "vetoed", blocked: false });
        expect(stateText(again)).toBe("Vetoed, again costs 2x");
    });

    it("does not tell of a veto before it is revealed", () => {
        const replies = [reply(1, "veto", 500)];
        expect(
            stateOf("radius:1kilometers", game({ asks, replies })).status,
        ).toBe("asked");
    });

    it("draws an open question of the same type, not the original", () => {
        const list = listQuestions(
            catalog("metric", "medium", here),
            game({ asks: [ask(1, "radius:1kilometers")] }),
        );
        const except = "radius:0.5kilometers";
        for (const value of [0, 0.5, 0.999]) {
            const drawn = drawRandom("radius", list, except, () => value)!;
            expect(drawn.type).toBe("radius");
            expect([except, "radius:1kilometers"]).not.toContain(drawn.subject);
        }
        expect(drawRandom("radius", [], except)).toBeUndefined();
        expect(openFirst(list, (x) => x.state).at(-1)!.state.status).toBe(
            "asked",
        );
    });
});
