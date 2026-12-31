import * as turf from "@turf/turf";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return { persistentAtom: (_: string, initial: unknown) => atom(initial) };
});
// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import { RULE_PAGES } from "@/components/game/HouseRules";
import { fillContextMenu } from "@/components/map/contextMenu";
import { packById, readyArea } from "@/lib/areas";
import { polyGeoJSON, questions } from "@/lib/context";
import { type GameSize, gameSize } from "@/lib/edition";
import {
    catalog,
    drawRandom,
    listQuestions,
    stateOf,
} from "@/lib/game/catalog";
import { setHouseRules } from "@/lib/game/clock";
import { ruleChangeText, setupNow, setupSentences } from "@/lib/game/flow";
import { houseRules } from "@/lib/game/ledger";
import { DEFAULT_RULES, type HouseRules } from "@/lib/game/model";
import {
    pickCodes,
    pickQuestions,
    presetOf,
    standardQuestions,
    switchQuestion,
    withPreset,
} from "@/lib/game/ruleChoices";
import {
    askTypes,
    tentacleDistance,
    tentacleKinds,
    tentacleText,
} from "@/lib/game/rules";
import {
    applyPreset,
    applyRuleSet,
    importRuleSet,
    ruleSets,
    ruleSetText,
    saveRuleSet,
} from "@/lib/game/ruleSets";
import { ownChoices, ruleGroups } from "@/lib/game/ruleSummary";
import { levelNeeded } from "@/lib/share/appLevel";

const NEAR = ["museum", "library", "cinema", "hospital"];
const FAR = ["theme_park", "zoo", "aquarium", "metro"];
const without = (...kinds: string[]): HouseRules => ({
    ...DEFAULT_RULES,
    ...pickQuestions(
        kinds.map((x) => `tentacles:${x}`),
        false,
        DEFAULT_RULES,
    ),
});
const asked = (rules: HouseRules, size: GameSize = "large") =>
    catalog("metric", size, undefined, rules.photos, rules)
        .filter((x) => x.type === "tentacles")
        .map((x) => x.value);
const line = (rules: HouseRules, size: GameSize = "large") =>
    ruleGroups(rules, size, "metric")[0].lines.find(
        (x) => x.page === "tentacles",
    )!;
const text = (rules: HouseRules) => {
    setHouseRules(rules);
    return setupNow.get();
};
const page = () =>
    renderToStaticMarkup(RULE_PAGES.tentacles!.content as any).replace(
        /&amp;/g,
        "&",
    );

beforeEach(() => {
    polyGeoJSON.set(
        turf.featureCollection([
            turf.bboxPolygon([13.3, 52.4, 13.5, 52.6]),
        ]) as any,
    );
    gameSize.set("large");
    setHouseRules(DEFAULT_RULES);
    questions.set([]);
    ruleSets.set([]);
});

describe("kinds of tentacles", () => {
    it("are all as before while none is switched off", () => {
        expect(asked(DEFAULT_RULES, "small")).toEqual([]);
        expect(asked(DEFAULT_RULES, "medium").sort()).toEqual([...NEAR].sort());
        expect(asked(DEFAULT_RULES).sort()).toEqual([...NEAR, ...FAR].sort());
        expect(tentacleKinds("large", {})).toEqual([...FAR, ...NEAR]);
        expect(line(DEFAULT_RULES)).toEqual({
            title: "Tentacles",
            text: "2 + 25 km",
            page: "tentacles",
            own: undefined,
        });
        expect(pickCodes(DEFAULT_RULES)).toEqual([]);
        const parts = JSON.parse(text(DEFAULT_RULES));
        expect(parts).not.toHaveProperty("picks");
        expect(parts).not.toHaveProperty("tentacles");
        expect(parts).not.toHaveProperty("regional");
        // On again is as never touched
        const off = without("zoo");
        expect(
            pickQuestions(["tentacles:zoo"], true, off).picks,
        ).toBeUndefined();
        expect(levelNeeded(DEFAULT_RULES)).toBe(0);
    });

    it.each([
        ["cinema", "Movie theaters"],
        ["zoo", "Zoos"],
    ])("can be switched off one by one: %s", (kind, name) => {
        const rules = without(kind);
        expect(rules.picks).toEqual({ [`tentacles:${kind}`]: false });
        expect(asked(rules)).toHaveLength(7);
        expect(asked(rules)).not.toContain(kind);
        expect(line(rules).text).toBe(`2 + 25 km, without ${name}`);
        expect(line(rules).own).toBe(`tentacles without ${name}`);
        expect(presetOf(rules, "large")).toBeNull();
        expect(levelNeeded(rules)).toBe(2);
        expect(setupSentences(text(DEFAULT_RULES), text(rules))).toEqual([
            `${name} (tentacles) is now off`,
        ]);
        const change = { picks: rules.picks };
        expect(ruleChangeText(DEFAULT_RULES, change, "large")).toBe(
            `${name[0].toLowerCase()}${name.slice(1)} (tentacles) on > off`,
        );
        const list = listQuestions(
            catalog("metric", "large", undefined, undefined, rules),
            { asks: [], replies: [], rules, now: 0 },
        );
        for (let i = 0; i < 200; i++) {
            expect(drawRandom("tentacles", list, i / 200)!.value).not.toBe(
                kind,
            );
        }
    });

    it("leave out a level of which all are off", () => {
        const noNear = without(...NEAR);
        const noFar = without(...FAR);
        expect(asked(noNear).sort()).toEqual([...FAR].sort());
        expect(tentacleText("metric", "large", noNear)).toBe("25 km");
        expect(tentacleText("metric", "large", noFar)).toBe("2 km");
        expect(line(noNear).text).toBe("25 km, 4 fewer");
        const custom = (rules: HouseRules) =>
            tentacleDistance("metric", "custom", "large", rules).value;
        expect([DEFAULT_RULES, noNear, noFar].map(custom)).toEqual([25, 25, 2]);
        // A medium game has no others
        expect(askTypes("medium", noNear)).not.toContain("tentacles");
        expect(askTypes("large", without(...NEAR, ...FAR))).not.toContain(
            "tentacles",
        );
        expect(askTypes("large", noNear)).toContain("tentacles");
        expect(line(without(...NEAR, ...FAR)).text).toBe("None");
        expect(setupSentences(text(DEFAULT_RULES), text(noNear))).toEqual([
            "Kinds of tentacles is now 4 of 8",
        ]);
    });

    it("only count within the level", () => {
        const rules = without("zoo");
        expect(asked(rules, "medium")).toHaveLength(4);
        expect(line(rules, "medium").own).toBeUndefined();
        expect(presetOf(rules, "medium")).toBe("standard");
        const none: HouseRules = { ...without("cinema"), tentacles: "none" };
        expect(asked(none)).toEqual([]);
        expect(line(none).text).toBe("None");
        expect(line(none).own).toBe("no tentacles");
    });

    it("go back with Standard, Expert and the usual ones", () => {
        const rules = without("cinema", "zoo");
        for (const preset of ["standard", "expert"] as const) {
            const next = withPreset(rules, preset);
            expect(next).toEqual(withPreset(DEFAULT_RULES, preset));
            expect(presetOf(next, "large")).toBe(preset);
        }
        expect(ownChoices(ruleGroups(rules, "large", "metric"))).toEqual([
            "Questions: tentacles without Zoos, without Movie theaters",
        ]);
        setHouseRules(rules);
        applyPreset("standard");
        expect(houseRules.get()).toEqual(DEFAULT_RULES);
        const both = {
            ...rules,
            ...pickQuestions(["matching:park"], false, rules),
        };
        expect(standardQuestions("tentacles", both).picks).toEqual({
            "matching:park": false,
        });
        expect(standardQuestions("matching", both).picks).toEqual(rules.picks);
    });

    it("are saved and passed on with the rules", () => {
        const rules = without("cinema", "metro");
        setHouseRules(rules);
        expect(saveRuleSet("Few")).toBe(true);
        const sent = ruleSetText(ruleSets.get()[0]);
        ruleSets.set([]);
        setHouseRules(DEFAULT_RULES);
        expect(applyRuleSet(importRuleSet(sent))).toBe("changed");
        expect(houseRules.get().picks).toEqual(rules.picks);
    });

    it("are not waited for before a question may come again", () => {
        const rules = { ...without("cinema"), xOnce: true };
        setHouseRules(rules);
        const blocked = (kinds: string[]) =>
            stateOf("tentacles:zoo", {
                asks: kinds.map((x, key) => ({
                    key,
                    type: "tentacles",
                    subject: `tentacles:${x}`,
                    label: x,
                    at: 1,
                    minutes: 5,
                    cost: 1,
                })),
                replies: [],
                rules,
                now: 10,
            }).blocked;
        expect(blocked(["zoo"])).toBe(true);
        expect(blocked([...NEAR, ...FAR].filter((x) => x !== "cinema"))).toBe(
            false,
        );
    });

    it("decide what a long press adds", () => {
        const added = (rules: HouseRules) => {
            setHouseRules(rules);
            questions.set([]);
            const items: any[] = [];
            fillContextMenu({
                contextmenu: {
                    removeAllItems: () => {},
                    addItem: (x: any) => items.push(x),
                },
            } as any);
            const item = items.find((x) => x.text === "Add tentacles");
            const latlng = { lat: 52.5, lng: 13.4, wrap: () => latlng };
            item?.callback({ latlng });
            return (questions.get()[0]?.data as any)?.locationType;
        };
        expect(added(DEFAULT_RULES)).toBe("theme_park");
        expect(added(without("theme_park"))).toBe("zoo");
        expect(added(without(...FAR))).toBe("museum");
        expect(added(without(...NEAR, ...FAR))).toBeUndefined();
    });

    it("have their rows by reach, those of the level only", () => {
        expect(page()).toContain("Small, within 2 km");
        expect(page()).toContain("Large, within 25 km");
        expect(page().match(/type="checkbox"/g)).toHaveLength(8);
        expect(page()).not.toContain("Back to the usual ones");
        setHouseRules(without("cinema"));
        expect(page()).toContain("Back to the usual ones");
        setHouseRules({ ...DEFAULT_RULES, tentacles: "near" });
        expect(page()).not.toContain("Large, within");
        setHouseRules({ ...DEFAULT_RULES, tentacles: "none" });
        expect(page()).not.toContain('type="checkbox"');
    });

    it("follow the regional game where it decides, else the usual switch", () => {
        const lake = packById("lake-constance")!;
        const on: HouseRules = {
            ...without("cinema", "museum"),
            regional: { [lake.id]: { on: true } },
        };
        polyGeoJSON.set(readyArea(lake) as any);
        // Museums are switched as everywhere, cinemas by the regional game
        expect(switchQuestion("tentacles:museum", true, on)).toEqual({
            picks: { "tentacles:cinema": false },
        });
        const back = {
            ...on,
            ...switchQuestion("tentacles:cinema", true, on),
        };
        expect(back.picks).toEqual(on.picks);
        expect(asked(on)).not.toContain("cinema");
        expect(asked(back)).toContain("cinema");
        expect(asked(back)).not.toContain("museum");
        setHouseRules(back);
        // One row each, with the five of the place in between
        expect(page().match(/type="checkbox"/g)).toHaveLength(8 + 5);
        expect(page().match(/Off for Lake Constance/g)).toHaveLength(3);
        expect(page().match(/On for Lake Constance/g)).toHaveLength(1);
        // A medium game has no large ones, whatever was switched
        const metro = {
            ...on,
            ...switchQuestion("tentacles:metro", true, on),
        };
        expect(asked(metro)).toContain("metro");
        expect(asked(metro, "medium")).not.toContain("metro");
    });
});
