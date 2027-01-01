import * as turf from "@turf/turf";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return { persistentAtom: (_: string, initial: unknown) => atom(initial) };
});
// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import { categoriesOf } from "@/components/cards/categories";
import { RULE_PAGES } from "@/components/game/HouseRules";
import { fillContextMenu } from "@/components/map/contextMenu";
import { packById, readyArea } from "@/lib/areas";
import { polyGeoJSON, questions } from "@/lib/context";
import { type GameSize, gameSize } from "@/lib/edition";
import {
    catalog,
    drawRandom,
    listQuestions,
    startLevel,
    stateOf,
} from "@/lib/game/catalog";
import { setHouseRules } from "@/lib/game/clock";
import { ruleChangeText, setupNow, setupSentences } from "@/lib/game/flow";
import { houseRules } from "@/lib/game/ledger";
import { DEFAULT_RULES, type HouseRules } from "@/lib/game/model";
import {
    choicesOf,
    CUSTOM_CHOICES,
    pickCodes,
    pickQuestions,
    presetOf,
    standardQuestions,
    switchQuestion,
    withPreset,
} from "@/lib/game/ruleChoices";
import {
    askTypes,
    distanceProblem,
    distancesOfTentacle,
    freeDistance,
    isAsked,
    subjectOf,
    tentacleDistance,
    tentacleKinds,
    tentaclesByReach,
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
            "Kinds of tentacles is now 4 of 9",
        ]);
    });

    it("only count within the level", () => {
        const rules = without("zoo");
        expect(asked(rules, "medium")).toHaveLength(4);
        expect(line(rules, "medium").own).toBeUndefined();
        expect(presetOf(rules, "medium")).toBe("common");
        const none: HouseRules = { ...without("cinema"), tentacles: "none" };
        expect(asked(none)).toEqual([]);
        expect(line(none).text).toBe("None");
        expect(line(none).own).toBe("no tentacles");
    });

    it("go back with Common, Expert and the usual ones", () => {
        const rules = without("cinema", "zoo");
        for (const preset of ["common", "expert"] as const) {
            const next = withPreset(rules, preset);
            expect(next).toEqual(withPreset(DEFAULT_RULES, preset));
            expect(presetOf(next, "large")).toBe(preset);
        }
        expect(ownChoices(ruleGroups(rules, "large", "metric"))).toEqual([
            "Questions: tentacles without Zoos, without Movie theaters",
        ]);
        setHouseRules(rules);
        applyPreset("common");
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
        // Each once per distance, and places of your own
        expect(page().match(/type="checkbox"/g)).toHaveLength(16 + 1);
        expect(page().match(/checked=""/g)).toHaveLength(8);
        expect(page()).toContain("Others within 2 km");
        expect(page()).toContain("Not in the rulebook. None of 4 on");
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
        expect(page().match(/type="checkbox"/g)).toHaveLength(2 * (8 + 5) + 1);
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

const withAlso = (...subjects: string[]): HouseRules => ({
    ...DEFAULT_RULES,
    ...pickQuestions(subjects, true, DEFAULT_RULES),
});
const km = (value: number) => ({ value, unit: "kilometers" }) as const;

describe("tentacles at their other distance", () => {
    it("are off at first, and are asked beside the usual ones", () => {
        expect(isAsked("tentacles:museum:far", DEFAULT_RULES)).toBe(false);
        const rules = withAlso("tentacles:museum:far", "tentacles:zoo:near");
        const byReach = tentaclesByReach("metric", "large", rules);
        expect(byReach.map((x) => x.distance)).toEqual([km(2), km(25)]);
        for (const { kinds } of byReach) {
            expect(kinds).toContain("museum");
            expect(kinds).toContain("zoo");
        }
        expect(distancesOfTentacle("metric", "museum", "large", rules)).toEqual(
            [km(2), km(25)],
        );
        expect(
            distancesOfTentacle("metric", "museum", "large", DEFAULT_RULES),
        ).toEqual([km(2)]);
        const museums = catalog("metric", "large", undefined, undefined, rules)
            .filter((x) => x.value === "museum" && x.type === "tentacles")
            .map((x) => [x.subject, x.name]);
        expect(museums).toEqual([
            ["tentacles:museum", "Museums within 2 km"],
            ["tentacles:museum:far", "Museums within 25 km"],
        ]);
        expect(asked(rules)).toHaveLength(10);
    });

    it("only count within the level", () => {
        const rules = withAlso("tentacles:museum:far", "tentacles:zoo:near");
        // A medium game: small ones only, now with zoos
        expect(asked(rules, "medium").sort()).toEqual([...NEAR, "zoo"].sort());
        expect(line(rules, "medium").own).toBe(
            "tentacles with Zoos within 2 km",
        );
        expect(presetOf(withAlso("tentacles:museum:far"), "medium")).toBe(
            "common",
        );
        expect(presetOf(rules, "large")).toBeNull();
        expect(presetOf(withPreset(rules, "common"), "large")).toBe("common");
    });

    it("are questions of their own, whatever the distances are", () => {
        const subject = (radius: number) =>
            subjectOf({
                id: "tentacles",
                data: {
                    locationType: "museum",
                    radius,
                    unit: "kilometers",
                },
            } as any);
        setHouseRules(withAlso("tentacles:museum:far"));
        expect(subject(2)).toBe("tentacles:museum");
        expect(subject(25)).toBe("tentacles:museum:far");
        setHouseRules({
            ...withAlso("tentacles:museum:far"),
            tentacleFar: km(20),
        });
        expect(subject(20)).toBe("tentacles:museum:far");
        // Both distances the same: one question
        const same = {
            ...withAlso("tentacles:museum:far"),
            tentacleNear: km(5),
            tentacleFar: km(5),
        };
        setHouseRules(same);
        expect(subject(5)).toBe("tentacles:museum");
        expect(asked(same).filter((x) => x === "museum")).toHaveLength(1);
    });

    it("can be on without the usual distance", () => {
        const rules: HouseRules = {
            ...DEFAULT_RULES,
            picks: {
                "tentacles:museum": false,
                "tentacles:museum:far": true,
            },
        };
        expect(tentacleDistance("metric", "museum", "large", rules)).toEqual(
            km(25),
        );
        expect(asked(rules, "medium")).not.toContain("museum");
    });

    it("are there for the questions of a place as well", () => {
        const lake = packById("lake-constance")!;
        polyGeoJSON.set(readyArea(lake) as any);
        const on: HouseRules = {
            ...DEFAULT_RULES,
            regional: { [lake.id]: { on: true } },
        };
        expect(isAsked("tentacles:lc-doner:far", on)).toBe(false);
        const far = {
            ...on,
            ...switchQuestion("tentacles:lc-doner:far", true, on),
        };
        expect(far.regional?.[lake.id]).toEqual({
            on: true,
            picks: { "tentacles:lc-doner:far": true },
        });
        expect(
            distancesOfTentacle("metric", "local:lc-doner", "large", far),
        ).toEqual([km(2), km(25)]);
        // Only at the other distance
        const only = {
            ...far,
            ...switchQuestion("tentacles:lc-doner", false, far),
        };
        expect(
            distancesOfTentacle("metric", "local:lc-doner", "large", only),
        ).toEqual([km(25)]);
        expect(categoriesOf("tentacles", only).map((x) => x.value)).toContain(
            "local:lc-doner",
        );
        expect(setupSentences(text(on), text(far))).toHaveLength(1);
    });
});

describe("switches for levels, radar and thermometer", () => {
    const pick = (...off: string[]): HouseRules => ({
        ...DEFAULT_RULES,
        ...pickQuestions(off, false, DEFAULT_RULES),
    });
    const entries = (rules: HouseRules, at?: { lat: number; lng: number }) =>
        catalog("metric", "large", at, undefined, rules);

    it("switch one level of one question", () => {
        const lake = { lat: 47.66, lng: 9.18 };
        const levels = (rules: HouseRules, value: string) =>
            entries(rules, lake)
                .filter((x) => x.value === value)
                .map((x) => x.level);
        expect(levels(DEFAULT_RULES, "zone")).toEqual([2, 4, 6, 8]);
        const rules = pick("matching:zone:4", "measuring:admin-measure:8");
        expect(levels(rules, "zone")).toEqual([2, 6, 8]);
        expect(levels(rules, "letter-zone")).toEqual([2, 4, 6, 8]);
        expect(levels(rules, "admin-measure")).toEqual([2, 4, 6]);
        setHouseRules(rules);
        // The usual one is off: the nearest which is not
        expect(startLevel("matching", "zone", lake, 3)).toBe(2);
        expect(startLevel("matching", "letter-zone", lake, 3)).toBe(4);
        expect(presetOf(rules, "large")).toBeNull();
        expect(pickCodes(rules)).toEqual([
            "-matching:zone:4",
            "-measuring:admin-measure:8",
        ]);
        expect(setupSentences(text(DEFAULT_RULES), text(rules))).toEqual([
            "Division, level 4 (matching) is now off",
            "Division border, level 8 (measuring) is now off",
        ]);
        expect(ownChoices(ruleGroups(rules, "large", "metric"))[0]).toContain(
            "matching without 1 level of divisions",
        );
        // Back to the usual ones, for the one kind only
        expect(standardQuestions("matching", rules).picks).toEqual({
            "measuring:admin-measure:8": false,
        });
        expect(levelNeeded(rules)).toBe(2);
    });

    it("know the levels of the game area, not of the place before it", () => {
        const html = () =>
            renderToStaticMarkup(RULE_PAGES.matching!.content as any);
        expect(html()).toContain("9 of 9 on");
        polyGeoJSON.set(readyArea(packById("lake-constance")!) as any);
        expect(html()).toContain("State or canton");
        expect(html()).toContain("4 of 4 on");
        // Once all levels were asked and the rest of the book, it starts afresh
        const rules: HouseRules = {
            ...DEFAULT_RULES,
            xOnce: true,
            picks: Object.fromEntries(
                choicesOf("matching")
                    .filter((x) => x.subject !== "matching:zone")
                    .map((x) => [x.subject, false]),
            ),
        };
        setHouseRules(rules);
        const blocked = (levels: number[]) =>
            stateOf("matching:zone:4", {
                asks: levels.map((x, key) => ({
                    key,
                    type: "matching",
                    subject: `matching:zone:${x}`,
                    label: "",
                    at: 1,
                    minutes: 5,
                    cost: 1,
                })),
                replies: [],
                rules,
                now: 10,
            }).blocked;
        expect(blocked([2, 4, 6])).toBe(true);
        expect(blocked([2, 4, 6, 8])).toBe(false);
    });

    it.each(["radius", "thermometer"] as const)("leave out %s", (type) => {
        const rules = pick(type);
        expect(askTypes("large", DEFAULT_RULES)).toContain(type);
        expect(askTypes("large", rules)).not.toContain(type);
        expect(entries(rules).some((x) => x.type === type)).toBe(false);
        expect(freeDistance(type, { ...rules, freeThermometer: true })).toBe(
            false,
        );
        expect(
            distanceProblem(type, km(5), {
                edition: "metric",
                size: "large",
                rules,
            }),
        ).toBe("Off in the house rules");
        expect(presetOf(rules, "large")).toBeNull();
        expect(withPreset(rules, "common")).toEqual(DEFAULT_RULES);
        expect(standardQuestions("matching", rules).picks).toEqual({
            [type]: false,
        });
        const name = type === "radius" ? "Radar" : "Thermometer";
        expect(setupSentences(text(DEFAULT_RULES), text(rules))).toEqual([
            `${name} is now off`,
        ]);
        expect(ownChoices(ruleGroups(rules, "large", "metric"))[0]).toContain(
            `no ${name.toLowerCase()}`,
        );
        const html = () =>
            renderToStaticMarkup(
                RULE_PAGES[type === "radius" ? "radar" : type]!.content as any,
            );
        expect(html()).not.toContain("Sizes to choose from");
        setHouseRules(DEFAULT_RULES);
        expect(html()).toContain("Sizes to choose from");
        expect(levelNeeded(rules)).toBe(2);
    });
});

describe("custom questions", () => {
    const has = (kind: "matching" | "measuring" | "tentacles", r: HouseRules) =>
        categoriesOf(kind, r).filter((x) => x.group === "Custom").length;

    it("are the zones only at first, and switched all at once or one by one", () => {
        expect(CUSTOM_CHOICES.map((x) => x.subject).sort()).toEqual([
            "matching:custom-points",
            "matching:custom-zone",
            "measuring:custom-measure",
            "tentacles:custom",
        ]);
        expect(has("matching", DEFAULT_RULES)).toBe(1);
        expect(has("measuring", DEFAULT_RULES)).toBe(0);
        expect(has("tentacles", DEFAULT_RULES)).toBe(0);
        const every: HouseRules = {
            ...DEFAULT_RULES,
            ...pickQuestions(
                CUSTOM_CHOICES.map((x) => x.subject),
                true,
                DEFAULT_RULES,
            ),
        };
        expect(has("matching", every)).toBe(2);
        expect(has("measuring", every)).toBe(1);
        expect(has("tentacles", every)).toBe(1);
        expect(line(every).text).toBe("2 + 25 km, with Custom places");
        const off: HouseRules = {
            ...DEFAULT_RULES,
            ...pickQuestions(
                CUSTOM_CHOICES.map((x) => x.subject),
                false,
                DEFAULT_RULES,
            ),
        };
        for (const kind of ["matching", "measuring", "tentacles"] as const) {
            expect(has(kind, off)).toBe(0);
        }
        // The questions of the book stay, and older apps are told
        expect(asked(off)).toHaveLength(8);
        expect(levelNeeded(off)).toBe(2);
        expect(line(off).text).toBe("2 + 25 km");
        const points: HouseRules = {
            ...DEFAULT_RULES,
            ...pickQuestions(["matching:custom-points"], true, DEFAULT_RULES),
        };
        expect(has("matching", points)).toBe(2);
        expect(has("tentacles", points)).toBe(0);
    });

    it("are zones in Common only, and places in no set", () => {
        for (const preset of ["common", "standard", "expert"] as const) {
            const rules = withPreset(DEFAULT_RULES, preset);
            expect(
                CUSTOM_CHOICES.map((x) => x.subject).filter((x) =>
                    isAsked(x, rules),
                ),
            ).toEqual(preset === "common" ? ["matching:custom-zone"] : []);
            expect(presetOf(rules, "large")).toBe(preset);
        }
    });

    it("have a switch for all on the page of questions", () => {
        const questionsPage = () =>
            renderToStaticMarkup(RULE_PAGES.questions!.content as any);
        expect(questionsPage()).toContain("Custom questions");
        expect(questionsPage()).toContain("On: custom zones");
        setHouseRules({
            ...DEFAULT_RULES,
            ...pickQuestions(["tentacles:custom"], true, DEFAULT_RULES),
        });
        expect(questionsPage()).toContain("On: custom zones, custom places");
    });
});
