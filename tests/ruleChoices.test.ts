import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return { persistentAtom: (_: string, initial: unknown) => atom(initial) };
});

import { categoriesOf } from "@/components/cards/categories";
import { ruleSections } from "@/components/rulebook/sections";
import { catalog } from "@/lib/game/catalog";
import { setHouseRules } from "@/lib/game/clock";
import { setupNow, setupSentences } from "@/lib/game/flow";
import { houseRules } from "@/lib/game/ledger";
import { DEFAULT_RULES, type HouseRules } from "@/lib/game/model";
import {
    choicesOf,
    LENGTH_COMPARE,
    pickQuestions,
    presetOf,
    standardQuestions,
    withPreset,
} from "@/lib/game/ruleChoices";
import {
    askTypes,
    freeDistance,
    isAsked,
    lengthStart,
    offeredDistances,
    tentacleLevel,
} from "@/lib/game/rules";
import { applyPreset, rulesSchema } from "@/lib/game/ruleSets";
import { groupSummary, ownChoices, ruleGroups } from "@/lib/game/ruleSummary";
import { openSetupPage } from "@/lib/gameTab";
import { back, panelPages } from "@/lib/panelPages";

const EXPERT = withPreset(DEFAULT_RULES, "expert");
const SIZES = ["small", "medium", "large"] as const;
const rules = (more: Partial<HouseRules>): HouseRules => ({
    ...DEFAULT_RULES,
    ...more,
});
const subjects = (own: HouseRules) =>
    catalog("metric", "medium", undefined, own.photos, own).map(
        (x) => x.subject,
    );
const summary = (own: HouseRules) =>
    Object.fromEntries(
        ruleGroups(own, "medium", "metric").map((x) => [x.id, groupSummary(x)]),
    );
const text = (own: HouseRules) => {
    setHouseRules(own);
    return setupNow.get();
};

beforeEach(() => setHouseRules(DEFAULT_RULES));
afterEach(() => setHouseRules(DEFAULT_RULES));

describe("Standard, Expert, Common or own", () => {
    it("knows both in every size", () => {
        for (const size of SIZES) {
            expect(presetOf(DEFAULT_RULES, size)).toBe("common");
            expect(presetOf(EXPERT, size)).toBe("expert");
        }
    });
    it("is own as soon as one setting differs", () => {
        const changes: Partial<HouseRules>[] = [
            { minutes: 10 },
            { photoMinutes: 7 },
            { clockStops: false },
            { noCards: true },
            { lateResume: false },
            { queueGap: false },
            { paste: true },
            { randomizeSame: false },
            { randomizeTime: "rest" },
            { longRadars: true },
            { freeThermometer: true },
            { tentacles: "both" },
            { photos: { picked: { you: true, "x-sky": false } } },
            { distances: { radius: [{ value: 3, unit: "kilometers" }] } },
            { picks: { ...EXPERT.picks, "matching:sea": false } },
        ];
        for (const change of changes) {
            // That photo is one of the usual ones
            if (!change.photos) {
                expect(presetOf(rules(change), "medium")).toBeNull();
            }
            // Some are by the book already
            const [[id, value]] = Object.entries(change);
            if (EXPERT[id as keyof HouseRules] === value) continue;
            expect(presetOf({ ...EXPERT, ...change }, "medium")).toBeNull();
        }
        for (const id of Object.keys(EXPERT) as (keyof HouseRules)[]) {
            if (id === "veto") continue;
            expect(
                presetOf({ ...EXPERT, [id]: undefined }, "large"),
            ).toBeNull();
            expect(presetOf(rules({ [id]: EXPERT[id] }), "large")).toBeNull();
        }
        expect(presetOf(rules({ veto: "again" }), "medium")).toBeNull();
        expect(presetOf(rules({ extras: false }), "medium")).toBeNull();
    });
    it("has the rulebook as printed in Standard", () => {
        const book = withPreset(DEFAULT_RULES, "standard");
        for (const size of SIZES) {
            expect(presetOf(book, size)).toBe("standard");
        }
        expect(rulesSchema.parse(book)).toEqual(book);
        expect(book).toMatchObject({
            veto: "again",
            extras: false,
            lateResume: false,
            queueGap: false,
            randomizeSame: false,
            longRadars: true,
        });
        // Its own distance for a radar is in the book
        expect(freeDistance("radius", book)).toBe(true);
        const on = subjects(book);
        expect(on.length).toBeLessThan(subjects(DEFAULT_RULES).length);
        const added = choicesOf("matching").filter((x) => x.added);
        for (const { subject } of added) expect(on).not.toContain(subject);
        expect(isAsked(LENGTH_COMPARE, book)).toBe(false);
        expect(isAsked("tentacles:custom", book)).toBe(false);
        expect(withPreset(book, "common")).toEqual(DEFAULT_RULES);
        expect(withPreset(EXPERT, "standard")).toEqual(book);
        const groups = ruleGroups(book, "medium", "metric");
        expect(groups.map((x) => groupSummary(x, "standard"))).toEqual([
            "Standard",
            "Standard",
            "Real cards",
            "Standard",
        ]);
    });
    it("does not mind how you play, and leaves that as it is", () => {
        const play: Partial<HouseRules> = {
            appCards: { sets: ["expansion"] },
            rests: [{ from: "22:00", to: "07:00", zone: "Europe/Berlin" }],
            edge: "zone",
            undoSeconds: 60,
            cardsOff: ["lux-1"],
        };
        expect(presetOf(rules(play), "medium")).toBe("common");
        expect(presetOf({ ...EXPERT, ...play }, "medium")).toBe("expert");
        expect(withPreset(rules(play), "expert")).toMatchObject(play);
        expect(withPreset(withPreset(rules(play), "expert"), "common")).toEqual(
            rules(play),
        );
    });
    it("reads values written out in full as the usual ones", () => {
        const full = rules({
            extras: true,
            clockStops: true,
            noCards: false,
            lateResume: true,
            queueGap: true,
            randomizeSame: true,
            randomizeTime: "new",
            freeRadar: true,
            longRadars: false,
            freeThermometer: false,
            smallTentacles: false,
            tentacles: "near",
        });
        expect(presetOf(full, "medium")).toBe("common");
        expect(presetOf(full, "large")).toBeNull();
    });
    it("keeps own photo questions, switched off", () => {
        const custom = [{ id: "own-1", name: "A bench" }];
        const next = withPreset(rules({ photos: { custom } }), "common");
        expect(next.photos?.custom).toEqual(custom);
        expect(presetOf(next, "medium")).toBe("common");
        expect(subjects(next)).toEqual(subjects(DEFAULT_RULES));
    });
    it("is applied and taken back without a trace", () => {
        const before = text(DEFAULT_RULES);
        expect(applyPreset("expert")).toBe("changed");
        expect(presetOf(houseRules.get(), "medium")).toBe("expert");
        expect(subjects(houseRules.get())).toEqual(subjects(EXPERT));
        applyPreset("common");
        expect(setupNow.get()).toBe(before);
    });
    it("clears own rules which an older app wrote", () => {
        setHouseRules(
            rules({
                extras: false,
                smallTentacles: true,
                veto: "again",
                distances: { radius: [{ value: 3, unit: "kilometers" }] },
            }),
        );
        applyPreset("common");
        expect(presetOf(houseRules.get(), "small")).toBe("common");
        applyPreset("expert");
        expect(presetOf(houseRules.get(), "small")).toBe("expert");
    });
});

describe("settings which stand on their own", () => {
    it("leaves out measuring alone", () => {
        const own = rules({ measuring: false });
        const left = subjects(DEFAULT_RULES).filter(
            (x) => !x.startsWith("measuring:"),
        );
        expect(subjects(own)).toEqual(left);
        expect(askTypes("large", own)).not.toContain("measuring");
        expect(askTypes("large", own)).toContain("tentacles");
        const ids = ruleSections("metric", own).map((x) => x.id);
        expect(ids).not.toContain("measuring");
        expect(ids).toContain("tentacles");
    });
    it("leaves out tentacles alone", () => {
        const own = rules({ tentacles: "none" });
        expect(tentacleLevel("large", own)).toBe("none");
        expect(askTypes("large", own)).toContain("measuring");
    });
    it("has a short list for radar and for thermometer", () => {
        const sizes = (kind: "radius" | "thermometer", own: HouseRules) =>
            offeredDistances(kind, "metric", "medium", own);
        const radar = rules({ xRadar: true });
        expect(sizes("radius", radar)).not.toEqual(
            sizes("radius", DEFAULT_RULES),
        );
        expect(sizes("thermometer", radar)).toEqual(
            sizes("thermometer", DEFAULT_RULES),
        );
        expect(freeDistance("radius", radar)).toBe(false);
        const thermometer = rules({ xThermometer: true });
        expect(sizes("radius", thermometer)).toEqual(
            sizes("radius", DEFAULT_RULES),
        );
        expect(freeDistance("radius", thermometer)).toBe(true);
    });
    it("switches any question of the lists off and on", () => {
        for (const kind of ["matching", "measuring", "weather"] as const) {
            for (const { subject, group } of choicesOf(kind)) {
                // In no list of all questions, as there is no one zone
                if (group === "Custom") continue;
                const was = isAsked(subject, {});
                const own = rules(pickQuestions([subject], !was, {}));
                const has = (x: HouseRules) =>
                    subjects(x).some(
                        (s) => s === subject || s.startsWith(`${subject}:`),
                    );
                expect(has(DEFAULT_RULES)).toBe(was);
                expect(has(own)).toBe(!was);
                expect(pickQuestions([subject], was, own).picks).toBe(
                    undefined,
                );
                expect(rulesSchema.parse(own)).toEqual(own);
            }
        }
    });
    it("limits divisions to the first four levels", () => {
        const zones = (own: HouseRules) =>
            subjects(own).filter((x) => x.startsWith("matching:zone:"));
        expect(zones(rules({ xLevels: true }))).toHaveLength(4);
        expect(zones(DEFAULT_RULES).length).toBeGreaterThan(4);
    });
});

describe("the extra questions, as older apps left them out", () => {
    const off = rules({ extras: false });
    it("leaves all of them out", () => {
        const names = categoriesOf("matching", off).map((x) => x.value);
        for (const x of ["major-city", "letter-zone", "same-mode"]) {
            expect(names).not.toContain(x);
        }
        expect(lengthStart("same-length-station", off)).toEqual({});
        expect(text(off)).toContain('"extras":false');
        expect(text(off)).not.toContain('"picks"');
    });
    it("can bring one back", () => {
        const own = rules({
            ...off,
            ...pickQuestions(["matching:major-city"], true, off),
        });
        expect(subjects(own)).toContain("matching:major-city");
        expect(subjects(own)).not.toContain("measuring:mcdonalds");
    });
    it("makes one kind usual again and leaves the others", () => {
        const own = rules(standardQuestions("matching", off));
        expect(subjects(own)).toContain("matching:major-city");
        expect(isAsked(LENGTH_COMPARE, own)).toBe(true);
        expect(subjects(own)).not.toContain("measuring:mcdonalds");
    });
});

describe("in words", () => {
    it("says Common, or what differs, by group", () => {
        expect(summary(DEFAULT_RULES)).toEqual({
            questions: "Common",
            asking: "Common",
            cards: "Real cards",
            map: "Common",
        });
        const own = summary(
            rules({
                ...pickQuestions(["matching:sea"], true, {}),
                measuring: false,
                minutes: 10,
                xNo: true,
                edge: "zone",
            }),
        );
        expect(own.questions).toBe("Matching with Sea or ocean; no measuring");
        expect(own.asking).toContain("10 min to answer");
        expect(own.cards).toContain("more cards for a “no”");
        expect(own.map).toBe("Hiding also outside the map");
    });
    it("lists only what goes when a set is chosen", () => {
        const own = rules({
            appCards: {},
            undoSeconds: 0,
            edge: "zone",
            xNo: true,
        });
        expect(ownChoices(ruleGroups(own, "medium", "metric"))).toEqual([
            "Cards and curses: more cards for a “no”",
        ]);
    });
    it("never calls a setting expert or of the show", () => {
        const all = ruleGroups(EXPERT, "large", "metric");
        // But for the curses which come out of the box of that name
        const said = JSON.stringify([all, choicesOf("matching")]);
        expect(said.replace(/expert expansion/g, "")).not.toMatch(
            /expert|of the show/i,
        );
    });
    it("tells what changed since somebody agreed", () => {
        const before = text(DEFAULT_RULES);
        const sea = text(rules(pickQuestions(["matching:sea"], true, {})));
        expect(setupSentences(before, sea)).toEqual([
            "Sea or ocean (matching) is now on",
        ]);
        const all = setupSentences(before, text(EXPERT));
        expect(all.length).toBeLessThan(20);
        expect(all).toContain("Weather questions is now on");
        expect(all).toContain("Measuring questions is now left out");
        // The same questions, once left out together and once singly
        const extras = text(rules({ extras: false }));
        const ids = [
            ...choicesOf("matching"),
            ...choicesOf("measuring"),
        ].filter(
            (x) => x.added && x.group !== "Custom" && isAsked(x.subject, {}),
        );
        const singly = text(
            rules(
                pickQuestions(
                    [...ids.map((x) => x.subject), LENGTH_COMPARE],
                    false,
                    {},
                ),
            ),
        );
        expect(setupSentences(extras, singly)).toEqual([]);
        expect(setupSentences(before, extras).length).toBeGreaterThan(0);
    });
});

describe("the way back from a page of the rules", () => {
    it("leads one step up", () => {
        openSetupPage("photos");
        expect(panelPages.get().share).toEqual([
            "setup",
            "setup-questions",
            "setup-photos",
        ]);
        back("share");
        expect(panelPages.get().share).toEqual(["setup", "setup-questions"]);
        openSetupPage("numbers");
        expect(panelPages.get().share).toEqual([
            "setup",
            "setup-cards",
            "setup-curses",
            "setup-numbers",
        ]);
        openSetupPage("asking");
        expect(panelPages.get().share).toEqual(["setup", "setup-asking"]);
    });
});

describe("the rulebook", () => {
    const section = (id: string, own: HouseRules, size = "large" as const) =>
        JSON.stringify(
            ruleSections("metric", own, size).find((x) => x.id === id) ?? "",
        );
    it("lists what can be asked in this game", () => {
        expect(section("matching", DEFAULT_RULES)).toContain("Mountain");
        const list = ruleSections("metric", EXPERT, "large")
            .find((x) => x.id === "matching")!
            .parts.find((x) => x.heading === "In this game")!.text![0];
        expect(list).not.toMatch(/Mountain|Street|consulate/);
        expect(list).toContain("Ecoregion");
        expect(section("radius", DEFAULT_RULES)).toContain('"160 km"');
        expect(section("radius", EXPERT)).not.toContain('"160 km"');
        expect(section("thermometer", DEFAULT_RULES)).toContain(
            "Large: 1 km, 5 km, 15 km, 75 km",
        );
        const none = rules(pickQuestions(["radius"], false, {}));
        expect(section("radius", none)).toBe('""');
    });
    it("has the game sizes and the expansion pack", () => {
        expect(section("round", DEFAULT_RULES)).toContain("Winston-Salem");
        expect(section("cards", DEFAULT_RULES)).toContain("expansion pack");
    });
});
