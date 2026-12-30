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
    withAsked,
} from "@/lib/game/catalog";
import type { Ask, HouseRules, Reply } from "@/lib/game/model";
import {
    distanceProblem,
    freeDistance,
    measure,
    offeredDistances,
    subjectOf,
    tentacleText,
} from "@/lib/game/rules";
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

    it("has them in small games by house rule", () => {
        const types = (smallTentacles?: boolean) =>
            catalog("metric", "small", here, undefined, {
                veto: "block",
                smallTentacles,
            }).map((x) => x.type);
        expect(types(true)).toContain("tentacles");
        expect(types(false)).not.toContain("tentacles");
    });

    const near = ["cinema", "hospital", "library", "museum"];
    const all = [...near, "aquarium", "metro", "theme_park", "zoo"].sort();
    const offered = (
        chosen: Edition,
        size: "small" | "medium" | "large",
        rules: Partial<HouseRules> = {},
    ) =>
        catalog(chosen, size, here, undefined, {
            veto: "block",
            ...rules,
        }).filter((x) => x.type === "tentacles");
    const kinds = (...args: Parameters<typeof offered>) =>
        offered(...args)
            .map((x) => x.value)
            .sort();

    it.each([
        ["small", []],
        ["medium", near],
        ["large", all],
    ] as const)("has the tentacles of the rulebook (%s)", (size, usual) => {
        expect(kinds("metric", size)).toEqual(usual);
        expect(kinds("metric", size, { tentacles: "none" })).toEqual([]);
        expect(kinds("metric", size, { tentacles: "near" })).toEqual(near);
        expect(kinds("metric", size, { tentacles: "both" })).toEqual(all);
    });

    it("reads the old rule in small games only, and the new one first", () => {
        const old = { smallTentacles: true };
        expect(kinds("metric", "small", old)).toEqual(all);
        expect(kinds("metric", "medium", old)).toEqual(near);
        expect(kinds("metric", "small", { ...old, tentacles: "none" })).toEqual(
            [],
        );
    });

    it("uses own tentacle distances, in either unit", () => {
        const rules: Partial<HouseRules> = {
            tentacles: "both",
            tentacleNear: { value: 3, unit: "miles" },
            tentacleFar: { value: 20, unit: "kilometers" },
        };
        for (const chosen of ["metric", "imperial"] as const) {
            const names = offered(chosen, "small", rules).map((x) => x.name);
            expect(names).toContain("Museums within 3 mi");
            expect(names).toContain("Zoos within 20 km");
        }
        const text = (chosen: Edition, more: Partial<HouseRules>) =>
            tentacleText(chosen, "large", more);
        expect(text("metric", {})).toBe("2 + 25 km");
        expect(text("imperial", {})).toBe("1 + 15 mi");
        expect(text("metric", rules)).toBe("3 mi + 20 km");
        expect(text("imperial", { tentacles: "near" })).toBe("1 mi");
        expect(text("metric", { tentacles: "none" })).toBe("none");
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

    it("draws an open question of the same type", () => {
        const list = listQuestions(
            catalog("metric", "medium", here),
            game({ asks: [ask(1, "radius:1kilometers")] }),
        );
        for (let seed = 0; seed < 50; seed++) {
            const drawn = drawRandom("radius", list, seed)!;
            expect(drawn.type).toBe("radius");
            expect(drawn.subject).not.toBe("radius:1kilometers");
        }
        expect(drawRandom("radius", [])).toBeUndefined();
        expect(openFirst(list, (x) => x.state).at(-1)!.state.status).toBe(
            "asked",
        );
    });
});

describe("distances of the house rules", () => {
    const rules = {
        veto: "block" as const,
        distances: {
            radius: [
                { value: 700, unit: "meters" as const },
                { value: 0.5, unit: "kilometers" as const },
                { value: 500, unit: "meters" as const },
            ],
        },
    };
    const radars = (entries: Entry[]) =>
        entries.filter((x) => x.type === "radius").map((x) => x.subject);
    const thermometer = (value: number) =>
        subjectOf(
            questionSchema.parse({
                id: "thermometer",
                key: 0.5,
                data: {
                    latA: here.lat,
                    lngA: here.lng,
                    latB: here.lat,
                    lngB: here.lng,
                    distance: { value, unit: "kilometers" },
                },
            }),
        );

    it("lists them instead of the standard ones, each once", () => {
        const listed = catalog("metric", "small", here, undefined, rules);
        expect(radars(listed)).toEqual([
            "radius:0.5kilometers",
            "radius:0.7kilometers",
        ]);
        expect(
            offeredDistances("thermometer", "metric", "small", rules),
        ).toHaveLength(2);
    });

    it("takes the same distance in another unit as the same", () => {
        expect(measure({ value: 500, unit: "meters" })).toBe(
            measure({ value: 0.5, unit: "kilometers" }),
        );
        expect(measure({ value: 1.609344, unit: "kilometers" })).toBe(
            measure({ value: 1, unit: "miles" }),
        );
    });

    it("keeps a chosen thermometer distance, with veto and cost", () => {
        const subject = thermometer(2.5);
        expect(subject).toBe("thermometer:2.5kilometers");
        const asks = [ask(1, subject)];
        expect(stateOf(subject, game({ asks })).cost).toBe(2);
        expect(
            stateOf(subject, game({ asks, replies: [reply(1, "veto")] }))
                .blocked,
        ).toBe(true);
    });

    it("lists asked own distances among the others, sorted", () => {
        const listed = withAsked(catalog("metric", "small", here), [
            ask(1, "radius:0.7kilometers"),
            ask(2, "radius:1kilometers"),
            ask(3, "thermometer:2.5kilometers"),
        ]);
        expect(radars(listed).slice(0, 3)).toEqual([
            "radius:0.5kilometers",
            "radius:0.7kilometers",
            "radius:1kilometers",
        ]);
        expect(listed.map((x) => x.subject)).toContain(
            "thermometer:2.5kilometers",
        );
    });

    it("allows own distances only where the house rules do", () => {
        expect(freeDistance("radius", { veto: "block" } as never)).toBe(true);
        // Own sizes in the list do not take the free ones away
        expect(freeDistance("radius", rules as never)).toBe(true);
        expect(freeDistance("radius", { ...rules, freeRadar: false })).toBe(
            false,
        );
        expect(freeDistance("thermometer", rules as never)).toBe(false);
        const own = { value: 2.5, unit: "kilometers" as const };
        const why = (freeThermometer: boolean) =>
            distanceProblem("thermometer", own, {
                edition: "metric",
                size: "small",
                rules: { veto: "block", freeThermometer },
            });
        expect(why(false)).toMatch(/house rules/);
        expect(why(true)).toBeNull();
    });

    it("blocks radars longer than the area is wide", () => {
        const long = { value: 40, unit: "kilometers" as const };
        const why = (longRadars: boolean) =>
            distanceProblem("radius", long, {
                edition: "metric",
                size: "small",
                rules: { veto: "block", longRadars },
                areaKm: 30,
            });
        expect(why(false)).toMatch(/wide/);
        expect(why(true)).toBeNull();
    });
});
