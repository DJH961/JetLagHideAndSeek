import { beforeEach, describe, expect, it } from "vitest";

import { hidingRadius, hidingRadiusUnits } from "@/lib/context";
import { edition } from "@/lib/edition";
import { changeHouseRules, setHouseRules } from "@/lib/game/clock";
import {
    curseDeck,
    houseRules,
    records,
    roundPlan,
    sizeNow,
    writeRecords,
} from "@/lib/game/ledger";
import { DEFAULT_RULES, type HouseRules } from "@/lib/game/model";
import { tentacleLevel } from "@/lib/game/rules";
import {
    applyRuleSet,
    deleteRuleSet,
    importRuleSet,
    parseRuleSet,
    type RuleSet,
    ruleSetChanges,
    ruleSets,
    ruleSetText,
    rulesNow,
    saveRuleSet,
} from "@/lib/game/ruleSets";
import { applySetup } from "@/lib/game/setupChange";

const own: HouseRules = {
    veto: "again",
    undoSeconds: 0,
    minutes: 7,
    photoMinutes: 15,
    clockStops: false,
    noCards: false,
    lateResume: false,
    queueGap: false,
    paste: true,
    randomizeSame: false,
    randomizeTime: "rest",
    edge: "zone",
    distances: { radius: [{ value: 3, unit: "kilometers" }] },
    longRadars: true,
    freeThermometer: true,
    tentacles: "near",
    tentacleNear: { value: 3, unit: "miles" },
    tentacleFar: { value: 20, unit: "kilometers" },
    freeRadar: false,
    rests: [{ from: "12:30", to: "13:15", zone: "Europe/Luxembourg" }],
    cardsOff: ["lux-2"],
    photos: {
        picked: { tree: false },
        custom: [{ id: "own-1", name: "A bench", must: "Whole bench" }],
    },
};
const card = { number: "1", name: "Dance", task: "Film a dance" };

const saved = (name: string) => ruleSets.get().find((x) => x.name === name)!;
/** A set as another phone would send it. */
const full = (name = "Ours"): RuleSet => ({
    name,
    size: "small",
    edition: "imperial",
    radius: { value: 0.3, unit: "miles" },
    hidingMinutes: 45,
    rules: own,
    deck: [card],
});

beforeEach(() => {
    writeRecords(
        Object.fromEntries(Object.keys(records.get()).map((k) => [k, null])),
    );
    ruleSets.set([]);
    applySetup({
        records: {
            size: "medium",
            edition: "metric",
            radius: { value: 500, unit: "meters" },
        },
    });
    setHouseRules(DEFAULT_RULES);
});

describe("saved rules", () => {
    it("brings back all of it", () => {
        saveRuleSet("Rulebook");
        expect(applyRuleSet(full())).toBe("changed");
        expect(houseRules.get()).toMatchObject(own);
        expect(sizeNow.get()).toBe("small");
        expect(edition.get()).toBe("imperial");
        expect(hidingRadius.get()).toBe(0.3);
        expect(hidingRadiusUnits.get()).toBe("miles");
        expect(roundPlan.get()?.minutes).toBe(45);
        expect(curseDeck.get()?.cards).toEqual([card]);
        expect(ruleSetChanges(full())).toEqual([]);
        expect(applyRuleSet(full())).toBe("same");

        expect(applyRuleSet(saved("Rulebook"))).toBe("changed");
        expect(ruleSetChanges(saved("Rulebook"))).toEqual([]);
        expect(houseRules.get().distances).toBeUndefined();
        expect(houseRules.get().minutes).toBeUndefined();
        expect(houseRules.get().photos?.custom).toEqual([]);
        expect(hidingRadius.get()).toBe(500);
        expect(curseDeck.get()).toBeNull();
    });

    it("tells what would change", () => {
        saveRuleSet("Rulebook");
        changeHouseRules({ undoSeconds: 15, veto: "again" });
        expect(ruleSetChanges(saved("Rulebook")).sort()).toEqual([
            "A vetoed question is now blocked",
            "Undo time is now 30 s",
        ]);
    });

    it("tells tentacles in small games apart", () => {
        applySetup({ records: { size: "small" } });
        saveRuleSet("Without");
        changeHouseRules({ smallTentacles: true });
        expect(ruleSetChanges(saved("Without"))).toEqual([
            "Tentacles is now as in the rulebook",
        ]);
        expect(applyRuleSet(saved("Without"))).toBe("changed");
        expect(houseRules.get().smallTentacles).toBeFalsy();
    });

    it("goes back and forth between old and new tentacle rules", () => {
        applySetup({ records: { size: "small" } });
        changeHouseRules({ smallTentacles: true });
        saveRuleSet("Old");
        changeHouseRules({
            smallTentacles: undefined,
            tentacles: "near",
            tentacleNear: { value: 3, unit: "kilometers" },
        });
        saveRuleSet("New");
        expect(ruleSetChanges(saved("Old"))).toEqual([
            "Tentacles is now 2 + 25 km",
        ]);
        expect(applyRuleSet(saved("Old"))).toBe("changed");
        expect(tentacleLevel("small", houseRules.get())).toBe("both");
        expect(houseRules.get().tentacleNear).toBeUndefined();
        expect(ruleSetChanges(saved("New"))).toEqual(["Tentacles is now 3 km"]);
        expect(applyRuleSet(saved("New"))).toBe("changed");
        expect(houseRules.get().smallTentacles).toBeFalsy();
        expect(ruleSetChanges(saved("New"))).toEqual([]);
    });

    it("tells only of radars when any radar distance goes off", () => {
        saveRuleSet("Any");
        changeHouseRules({ freeRadar: false });
        expect(ruleSetChanges(saved("Any"))).toEqual([
            "Any radar distance is now on",
        ]);
    });

    it("does not change with the rules, nor keep earlier answer times", () => {
        changeHouseRules({ minutesBefore: [{ until: 5, minutes: 5 }] });
        saveRuleSet("  Ours ");
        changeHouseRules({ undoSeconds: 60 });
        expect(saved("Ours").rules).toEqual({ veto: "block" });
        expect(rulesNow.get().rules).not.toHaveProperty("minutesBefore");
    });

    it("keeps nothing it could not read again", () => {
        writeRecords({
            "q:deck": {
                cards: [{ ...card, task: "x".repeat(6000) }],
                by: "",
                at: 1,
            },
        });
        expect(saveRuleSet("Long")).toBe(false);
        expect(ruleSets.get()).toEqual([]);
    });

    it("is in use whatever the order of cards and photo questions", () => {
        const photo = (id: string) => ({ id, name: id });
        const cards = ["10", "2"].map((number) => ({ ...card, number }));
        const set = {
            ...full(),
            deck: cards,
            rules: { ...own, photos: { custom: ["b", "a"].map(photo) } },
        };
        changeHouseRules({ photos: { custom: [photo("a")] } });
        expect(applyRuleSet(set)).toBe("changed");
        expect(curseDeck.get()?.cards.map((x) => x.number)).toEqual([
            "2",
            "10",
        ]);
        expect(ruleSetChanges(set)).toEqual([]);
        expect(applyRuleSet(set)).toBe("same");
    });

    it("has one of each name", () => {
        saveRuleSet("Ours");
        changeHouseRules({ undoSeconds: 60 });
        saveRuleSet("ours");
        saveRuleSet(" ");
        expect(ruleSets.get().map((x) => x.name)).toEqual(["ours"]);
        expect(ruleSets.get()[0].rules.undoSeconds).toBe(60);
        deleteRuleSet("OURS");
        expect(ruleSets.get()).toEqual([]);
    });
});

describe("rules as text", () => {
    it("comes back the same, also out of a message", () => {
        const text = `Our rules:\n${ruleSetText(full())}\nSee you`;
        expect(parseRuleSet(text)).toEqual(full());
    });

    it("keeps both when another set has the name, and one when equal", () => {
        saveRuleSet("Ours");
        const text = ruleSetText(full());
        expect(importRuleSet(text).name).toBe("Ours 2");
        expect(importRuleSet(ruleSetText(full("Ours 2"))).name).toBe("Ours 2");
        expect(importRuleSet(text).name).toBe("Ours 2");
        expect(ruleSets.get().map((x) => x.name)).toEqual(["Ours", "Ours 2"]);
    });

    it("refuses what is no set, and keeps nothing of it", () => {
        const broken = (change: object) =>
            ruleSetText({ ...full(), ...change } as RuleSet);
        for (const text of [
            "",
            "hello",
            ruleSetText(full()).slice(0, 80),
            '{"type":"FeatureCollection"}',
            broken({ size: "huge" }),
            broken({ rules: { veto: "block", minutes: 900 } }),
            broken({ name: " " }),
            broken({ version: 2 }),
        ]) {
            expect(() => importRuleSet(text)).toThrow();
        }
        expect(ruleSets.get()).toEqual([]);
    });
});
