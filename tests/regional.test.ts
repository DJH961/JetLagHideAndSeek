import { readFileSync } from "node:fs";

import * as turf from "@turf/turf";
import { type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return { persistentAtom: (_: string, initial: unknown) => atom(initial) };
});
// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));
const { cacheFetch } = vi.hoisted(() => ({ cacheFetch: vi.fn() }));
vi.mock("@/maps/api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/api")>()),
    cacheFetch,
}));

import {
    categoriesOf,
    findCategory,
    recentCategories,
    rememberCategory,
} from "@/components/cards/categories";
import { CategoryGrid } from "@/components/cards/CategoryGrid";
import { MatchingQuestionComponent } from "@/components/cards/matching";
import { MeasuringQuestionComponent } from "@/components/cards/measuring";
import { TentacleQuestionComponent } from "@/components/cards/tentacles";
import { RULE_PAGES } from "@/components/game/HouseRules";
import { stopsFitting } from "@/components/hider/zones";
import { packById, readyArea, readyStations } from "@/lib/areas";
import {
    customStations,
    includeDefaultStations,
    mapGeoJSON,
    mapGeoLocation,
    polyGeoJSON,
    questions,
    useCustomStations,
} from "@/lib/context";
import { edition, gameSize } from "@/lib/edition";
import {
    catalog,
    drawRandom,
    listQuestions,
    stateOf,
} from "@/lib/game/catalog";
import { setHouseRules } from "@/lib/game/clock";
import { ruleChangeText, setupNow, setupSentences } from "@/lib/game/flow";
import { houseRules, writeRecords } from "@/lib/game/ledger";
import { DEFAULT_RULES, type HouseRules } from "@/lib/game/model";
import { photosInPlay, ruleOfSubject } from "@/lib/game/photoRules";
import { presetRegional } from "@/lib/game/regional";
import {
    pickRegional,
    regionHere,
    switchRegion,
} from "@/lib/game/regionalGame";
import {
    changedChoices,
    pickCodes,
    presetOf,
    standardQuestions,
    switchQuestion,
    withPreset,
} from "@/lib/game/ruleChoices";
import {
    askTypes,
    isAsked,
    subjectOf,
    tentacleKinds,
    tentaclesByReach,
    valueOf,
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
import { INITIAL_HIDER } from "@/lib/hider";
import { answerText as pasted } from "@/lib/hiderController";
import { levelNeeded } from "@/lib/share/appLevel";
import { mergeQuestion, mergeSettings } from "@/lib/share/merge";
import { questionTitle } from "@/lib/share/send";
import { buildQuestion, triedData } from "@/lib/tryQuestions";
import { loadAhead } from "@/lib/warmUp";
import { affectsArea, answerChoices } from "@/maps/answers";
import { computeQuestionArea, type MapArea } from "@/maps/engine";
import { allStops } from "@/maps/geo-utils";
import { determineHiderAnswer } from "@/maps/hiderAnswer";
import { tentaclePartition } from "@/maps/questions/tentacles";
import { findPinZone, findReference } from "@/maps/reference";
import { type AreaPlaces, endingOf, loadAreaPlaces } from "@/maps/regional";
import { type Question, questionSchema } from "@/maps/schema";
import { loadStations } from "@/maps/stations";

const lake = packById("lake-constance")!;
const file: AreaPlaces = JSON.parse(
    readFileSync("public/areas/lake-constance/places.json", "utf8"),
);
// Until the real one is in the file
file.lines = {
    shore: [
        [
            [9.17, 47.66],
            [9.27, 47.69],
            [9.48, 47.65],
            [9.68, 47.55],
        ],
        [
            [9.17, 47.66],
            [9.37, 47.57],
            [9.5, 47.48],
        ],
    ],
    ...file.lines,
};

const signal = new AbortController().signal;
const square = (lng: number, lat: number, wide = 0.1) =>
    turf.featureCollection([
        turf.bboxPolygon([lng - wide, lat - wide, lng + wide, lat + wide]),
    ]) as any;
const start = mapGeoLocation.get();
const goLake = () => polyGeoJSON.set(readyArea(lake) as any);
const goBerlin = () => polyGeoJSON.set(square(13.4, 52.52));
const goLuxembourg = () => polyGeoJSON.set(square(6.13, 49.61));

const ON: HouseRules = {
    ...DEFAULT_RULES,
    regional: { "lake-constance": { on: true } },
};
const withPicks = (picks: Record<string, boolean>): HouseRules => ({
    ...DEFAULT_RULES,
    regional: { "lake-constance": { on: true, picks } },
});
const list = (rules: HouseRules, size: "medium" | "large" = "large") =>
    catalog("metric", size, undefined, rules.photos, rules);
const subjects = (rules: HouseRules) => list(rules).map((x) => x.subject);
const everything = (rules: HouseRules) => {
    setHouseRules(rules);
    return JSON.stringify([
        list(rules),
        list(rules, "medium"),
        askTypes("large", rules),
        categoriesOf("matching", rules),
        categoriesOf("measuring", rules),
        categoriesOf("tentacles", rules),
        ruleGroups(rules, "large", "metric"),
        presetOf(rules, "large"),
        setupNow.get(),
        levelNeeded(rules),
        photosInPlay("large", rules.photos),
    ]);
};
const GONE = ["cinema", "hospital", "aquarium", "metro"].map(
    (x) => `tentacles:${x}`,
);

beforeEach(() => {
    cacheFetch.mockReset();
    cacheFetch.mockImplementation(async (url: string) => {
        expect(url).toMatch(/areas\/lake-constance\/places\.json\?v=/);
        return new Response(JSON.stringify(file));
    });
    mapGeoLocation.set(start);
    mapGeoJSON.set(null);
    goLake();
    gameSize.set("large");
    setHouseRules(DEFAULT_RULES);
    questions.set([]);
    ruleSets.set([]);
});

describe("other places", () => {
    it("do not notice a regional game, also after switching over", () => {
        const kept = withPicks({ "tentacles:cinema": true });
        for (const go of [goBerlin, goLuxembourg]) {
            go();
            expect(regionHere.get()).toBeNull();
            expect(everything(kept)).toBe(everything(DEFAULT_RULES));
            // Asked for in Berlin, the usual switches are the usual ones
            expect(switchQuestion("matching:park", false, kept)).toEqual({
                picks: { "matching:park": false },
            });
        }
        goLake();
        expect(regionHere.get()).toBe(lake);
        expect(subjects(kept)).toContain("tentacles:cinema");
        expect(subjects(kept)).toContain("tentacles:lc-brewery");
    });

    it("load no file and never ask a regional question", async () => {
        goBerlin();
        setHouseRules(ON);
        expect(isAsked("tentacles:lc-brewery", ON)).toBe(false);
        expect(
            isAsked("matching:lc-castle", {
                picks: { "matching:lc-castle": true },
            }),
        ).toBe(false);
        expect(cacheFetch).not.toHaveBeenCalled();
    });

    it("are as at the lake while the button is off", () => {
        const none = everything(DEFAULT_RULES);
        expect(none).not.toMatch(/lc-|lake-constance/i);
        const off = { ...DEFAULT_RULES, ...switchRegion(ON, lake, false) };
        expect(off.regional).toEqual({ "lake-constance": { on: false } });
        expect(everything(off)).toBe(none);
        // Switches are kept for the next time, and do nothing
        const later = {
            ...DEFAULT_RULES,
            ...switchRegion(withPicks({ "matching:sea": true }), lake, false),
        };
        expect(later.regional!["lake-constance"].on).toBe(false);
        expect(everything(later)).toBe(none);
        const { regional } = switchRegion(later, lake, true);
        expect(regional!["lake-constance"].picks).toEqual({
            "matching:sea": true,
        });
    });

    it("keep their recently used categories", () => {
        recentCategories.set({});
        for (const x of ["park", "zoo", "peak", "museum"]) {
            rememberCategory("matching", `${x}-full`);
        }
        rememberCategory("matching", "local:lc-castle");
        expect(recentCategories.get().matching).toEqual([
            "local:lc-castle",
            "museum-full",
            "peak-full",
            "zoo-full",
            "park-full",
        ]);
    });
});

describe("the preset of a place", () => {
    const clock = (foundAt: number | null) =>
        writeRecords({
            "q:game": {
                size: "large",
                hidingFrom: Date.now(),
                hidingMinutes: 60,
                seekFrom: null,
                foundAt,
                pauses: [],
                team: "",
                hiders: [],
            },
        });

    it("is common with its questions, until they are switched off", () => {
        presetRegional();
        expect(houseRules.get().regional).toEqual(ON.regional);
        expect(presetOf(houseRules.get(), "large")).toBe("common");
        setHouseRules({
            ...houseRules.get(),
            ...switchRegion(houseRules.get(), lake, false),
        });
        presetRegional();
        expect(isAsked("tentacles:lc-brewery", houseRules.get())).toBe(false);
    });

    it("changes nothing elsewhere, nor while a clock runs", () => {
        goBerlin();
        presetRegional();
        expect(houseRules.get()).toEqual(DEFAULT_RULES);
        goLake();
        clock(null);
        presetRegional();
        expect(houseRules.get()).toEqual(DEFAULT_RULES);
        writeRecords({ "q:game": null });
        presetRegional();
        expect(houseRules.get().regional).toEqual(ON.regional);
    });
});

describe("the regional game", () => {
    it("brings its questions and leaves the useless ones out", () => {
        const now = subjects(ON);
        for (const { id, kinds } of lake.questions!) {
            for (const { kind, off } of kinds) {
                expect(now.includes(`${kind}:${id}`)).toBe(!off);
            }
        }
        for (const x of lake.swapsOut!) expect(now).not.toContain(x);
        for (const x of lake.swapsIn!) expect(now).toContain(x);
        for (const { id } of lake.photos!) {
            expect(now).toContain(`photo:${id}`);
            expect(ruleOfSubject(`photo:${id}`)).toBeDefined();
        }
        expect(new Set(now).size).toBe(now.length);
        const names = list(ON).map((x) => x.name);
        expect(names).toContain("Breweries within 25 km");
        expect(names).toContain("Döner places within 2 km");
        expect(names).toContain("Aldi or Hofer");
    });

    it("draws none of those by Randomize, and each is back by its switch", () => {
        const none = { asks: [], replies: [], now: 0 };
        const drawn = (rules: HouseRules) => {
            const all = listQuestions(list(rules), { ...none, rules });
            return new Set(
                Array.from(
                    { length: 200 },
                    (_, i) => drawRandom("tentacles", all, i / 200)!.subject,
                ),
            );
        };
        for (const subject of GONE) {
            expect(subjects(DEFAULT_RULES)).toContain(subject);
            expect(drawn(ON)).not.toContain(subject);
            const back = {
                ...ON,
                ...pickRegional(ON, lake, [subject], true),
            };
            expect(subjects(back).filter((x) => GONE.includes(x))).toEqual([
                subject,
            ]);
            expect(pickRegional(back, lake, [subject], false).regional).toEqual(
                ON.regional,
            );
        }
        for (const subject of lake.swapsOut!) {
            expect(subjects(withPicks({ [subject]: true }))).toContain(subject);
        }
        for (const x of ["tentacles:museum", "tentacles:lc-doner"]) {
            expect(subjects(withPicks({ [x]: false }))).not.toContain(x);
        }
    });

    it("has no tentacles or measuring where the rules leave them out", () => {
        const expert = withPreset(ON, "expert");
        expect(expert.regional).toEqual(ON.regional);
        expect(tentacleKinds("large", expert)).toEqual([]);
        expect(
            subjects(expert).filter((x) => /^(tentacles|measuring):/.test(x)),
        ).toEqual([]);
        expect(subjects(expert)).toContain("matching:lc-castle");
        expect(presetOf(expert, "large")).toBe("expert");
        expect(presetOf(ON, "large")).toBe("common");
        setHouseRules(ON);
        applyPreset("expert");
        expect(houseRules.get().regional).toEqual(ON.regional);
        applyPreset("common");
        expect(houseRules.get()).toEqual(ON);
    });

    it("counts for “no question twice”", () => {
        const rules = { ...ON, xOnce: true };
        setHouseRules(rules);
        const tentacles = subjects(rules).filter((x) =>
            x.startsWith("tentacles:"),
        );
        const blocked = (asked: string[], subject: string) =>
            stateOf(subject, {
                asks: asked.map((x, key) => ({
                    key,
                    type: "tentacles",
                    subject: x,
                    label: x,
                    at: 1,
                    minutes: 5,
                    cost: 1,
                })),
                replies: [],
                rules,
                now: 10,
            }).blocked;
        const brewery = "tentacles:lc-brewery";
        expect(blocked([brewery], brewery)).toBe(true);
        expect(blocked([brewery], "tentacles:lc-doner")).toBe(false);
        // Those switched off are not waited for
        expect(blocked(tentacles, brewery)).toBe(false);
    });

    it("keeps its switches apart from the usual ones", () => {
        expect(switchQuestion("matching:sea", true, ON)).toEqual({
            regional: {
                "lake-constance": { on: true, picks: { "matching:sea": true } },
            },
        });
        expect(switchQuestion("matching:park", false, ON)).toEqual({
            picks: { "matching:park": false },
        });
        expect(changedChoices(ON)).toEqual([]);
        expect(pickCodes(ON)).toEqual([]);
        expect(standardQuestions("matching", ON).picks).toBeUndefined();
        const groups = ruleGroups(ON, "large", "metric");
        expect(ownChoices(groups)).toEqual([]);
        const line = groups[0].lines.find((x) => /Regional/.test(x.title))!;
        expect(line.text).toMatch(/^Lake Constance, \d+ of \d+ in play$/);
    });

    it("is part of what everybody agrees to, and said in words", () => {
        const text = (rules: HouseRules) => {
            setHouseRules(rules);
            return setupNow.get();
        };
        const [off, on] = [text(DEFAULT_RULES), text(ON)];
        expect(setupSentences(off, on)).toEqual([
            "Regional questions is now Lake Constance",
        ]);
        const without = withPicks({
            "tentacles:lc-doner": false,
            "photo:lc-menu": false,
        });
        expect(setupSentences(on, text(without)).sort()).toEqual([
            "A Döner menu board (photo) is now off",
            "Döner places (tentacles) is now off",
        ]);
        expect(setupSentences(text(without), on)).toContain(
            "Döner places (tentacles) is now on",
        );
        expect(
            ruleChangeText(DEFAULT_RULES, { regional: ON.regional }, "large"),
        ).toBe("regional questions off > Lake Constance");
        // The same before and after a border is loaded
        polyGeoJSON.set(null);
        mapGeoLocation.set({
            ...start,
            properties: {
                ...start.properties,
                extent: [47.75, 9.1, 47.6, 9.3],
            },
            geometry: { type: "Point", coordinates: [47.67, 9.17] },
        } as any);
        const before = text(ON);
        mapGeoJSON.set(square(9.2, 47.68, 0.05));
        expect(text(ON)).toBe(before);
        expect(regionHere.get()).toBe(lake);
    });

    it("is saved and passed on with the rules", () => {
        const rules = withPicks({ "tentacles:cinema": true });
        setHouseRules(rules);
        expect(saveRuleSet("Lake")).toBe(true);
        const sent = ruleSetText(ruleSets.get()[0]);
        ruleSets.set([]);
        setHouseRules(DEFAULT_RULES);
        const set = importRuleSet(sent);
        expect(set.rules.regional).toEqual(rules.regional);
        expect(applyRuleSet(set)).toBe("changed");
        expect(houseRules.get().regional).toEqual(rules.regional);
        const both = mergeSettings(
            ON,
            withPicks({ "matching:sea": true }) as any,
            withPicks({ "tentacles:lc-doner": false }) as any,
        );
        expect(both.regional).toEqual(
            withPicks({ "matching:sea": true, "tentacles:lc-doner": false })
                .regional,
        );
    });

    it("needs app level 2 only while it is played", () => {
        expect(levelNeeded(ON)).toBe(2);
        expect(levelNeeded(DEFAULT_RULES)).toBe(0);
        goBerlin();
        expect(levelNeeded(ON)).toBe(0);
    });

    it("loads its places ahead of time, only while it is on", async () => {
        // The other files are not what this is about
        vi.spyOn(console, "log").mockImplementation(() => {});
        cacheFetch.mockImplementation(async (url: string) =>
            /places\.json/.test(url)
                ? new Response(JSON.stringify(file))
                : new Response(null, { status: 404 }),
        );
        vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
        const asked = () =>
            cacheFetch.mock.calls.filter(([url]) => /places\.json/.test(url))
                .length;
        await loadAhead([9, 47.5, 9.1, 47.6]);
        expect(asked()).toBe(0);
        setHouseRules(ON);
        await loadAhead([9, 47.5, 9.1, 47.6]);
        expect(asked()).toBe(1);
        // Kept from now on
        await loadAreaPlaces(lake);
        expect(asked()).toBe(1);
        vi.unstubAllGlobals();
    });
});

const town = { lat: 47.6603, lng: 9.1758 };
const ask = (
    id: "matching" | "measuring" | "tentacles",
    local: string,
    at = town,
) => {
    const entry = list(ON).find((x) => x.subject === `${id}:${local}`)!;
    return buildQuestion(
        {
            key: 0.5,
            label: "",
            subject: entry.subject,
            id,
            data: triedData(entry),
        },
        at,
    );
};
const answered = (question: Question, patch: object) =>
    ({
        ...question,
        data: { ...question.data, ...patch, answered: true },
    }) as Question;
const hiderAt = (at: { lat: number; lng: number }, name = "Here") => ({
    ...INITIAL_HIDER,
    enabled: true,
    // All from the station, also with the pin inside the zone
    endgame: "off" as const,
    station: { id: "node/1", name, ...at },
});

/** Always the same places, spread over the area. */
const spots = (count: number, around?: typeof town, km = 0) => {
    let seed = 7;
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const [w, s, e, n] = turf.bbox(readyArea(lake));
    const found: (typeof town)[] = [];
    while (found.length < count) {
        const [lng, lat] = around
            ? turf.destination(
                  [around.lng, around.lat],
                  km * Math.sqrt(next()),
                  360 * next(),
              ).geometry.coordinates
            : [w + next() * (e - w), s + next() * (n - s)];
        if (
            turf.booleanPointInPolygon([lng, lat], readyArea(lake).features[0])
        ) {
            found.push({ lat, lng });
        }
    }
    return found;
};

/** The answer of a hider keeps them on the map; every other one does not. */
const agree = async (question: Question, places: (typeof town)[]) => {
    const map = readyArea(lake) as MapArea;
    mapGeoJSON.set(map as any);
    const seen = new Set<string>();
    let checked = 0;
    for (const place of places) {
        const answer = await determineHiderAnswer(
            question,
            hiderAt(place),
            1,
            "kilometers",
        );
        if (answer.status !== "ok") throw new Error(answer.message);
        if (answer.closeCall) continue;
        checked++;
        seen.add(answer.answerId);
        for (const { id, patch } of await answerChoices(question)) {
            if (id !== answer.answerId && question.id === "tentacles") continue;
            const area = await computeQuestionArea(
                answered(question, patch),
                map,
            );
            const on =
                !!area &&
                turf.booleanPointInPolygon([place.lng, place.lat], area);
            expect([question.data, place, id, on]).toEqual([
                question.data,
                place,
                id,
                id === answer.answerId,
            ]);
        }
    }
    expect(checked).toBeGreaterThan(places.length / 2);
    return seen;
};

describe("hiders and seekers agree", () => {
    beforeEach(() => {
        setHouseRules(ON);
        mapGeoJSON.set(readyArea(lake) as any);
    });

    it("on breweries within 25 km", async () => {
        const question = ask("tentacles", "lc-brewery");
        expect(question.data).toMatchObject({
            locationType: "local",
            local: "lc-brewery",
            radius: 25,
            unit: "kilometers",
        });
        const { points } = await tentaclePartition(question.data as any);
        const near = file.points.brewery.filter(
            ([, , lat, lng]) =>
                turf.distance([lng, lat], [9.1758, 47.6603]) < 25,
        );
        expect(points.features.length).toBeGreaterThan(1);
        expect(points.features.length).toBeLessThanOrEqual(near.length);
        const seen = await agree(question, spots(40, town, 35));
        expect(seen.size).toBeGreaterThan(3);
        expect(seen).toContain("none");
    });

    it("on Döner within 2 km", async () => {
        const question = ask("tentacles", "lc-doner");
        expect(question.data).toMatchObject({ radius: 2, unit: "kilometers" });
        expect(
            (await agree(question, spots(40, town, 3))).size,
        ).toBeGreaterThan(3);
    });

    it("on the nearest castle", async () => {
        const seen = await agree(ask("matching", "lc-castle"), [
            ...spots(20, town, 4),
            ...spots(20),
        ]);
        expect([...seen].sort()).toEqual(["different", "same"]);
    });

    it("on the distance to castles, breweries and the shore", async () => {
        for (const id of ["lc-castle", "lc-brewery", "lc-shore"]) {
            const question = ask("measuring", id, { lat: 47.72, lng: 9.3 });
            const seen = await agree(question, spots(30));
            expect([...seen].sort()).toEqual(["closer", "further"]);
        }
    }, 120_000);

    it("on places with nothing in reach: nothing is ruled out", async () => {
        const map = readyArea(lake) as MapArea;
        const far = spots(300).find(
            (at) =>
                !file.points.doner.some(
                    ([, , lat, lng]) =>
                        turf.distance([lng, lat], [at.lng, at.lat]) < 3,
                ),
        )!;
        const question = ask("tentacles", "lc-doner", far);
        const answer = await determineHiderAnswer(
            question,
            hiderAt(far),
            1,
            "kilometers",
        );
        expect(answer).toMatchObject({ status: "ok", answerId: "none" });
        const area = await computeQuestionArea(
            answered(question, { location: false }),
            map,
        );
        expect(turf.area(area!)).toBeCloseTo(turf.area(map), -3);
    });
});

describe("the ending of a place's name", () => {
    const { endings } = lake.questions!.find((x) => x.about === "ending")!;

    it("is the longest of the list, of the town only", () => {
        const of = (name: string) => endingOf(name, endings!);
        expect(of("Überlingen Therme")).toBe("ingen");
        expect(of("Bad Schussenried")).toBe("ried");
        expect(of("St. Margrethen SG")).toBe("en");
        expect(of("Meersburg (ferry)")).toBe("burg");
        expect(of("Weinfelden")).toBe("en");
        expect(of("Lochau-Hörbranz")).toBe("au");
        expect(of("Chur")).toBeNull();
        expect(of("(Bad)")).toBeNull();
    });

    it("rules out stations on both sides alike", async () => {
        setHouseRules(ON);
        const { customStations: all } = readyStations(lake);
        useCustomStations.set(true);
        includeDefaultStations.set(false);
        customStations.set(all);
        const places = await loadStations(signal);
        const stops = allStops(places);
        const from = (test: (x: string | null) => boolean) =>
            all.find((x) => test(endingOf(x.name!, endings!)))!;
        for (const seekers of [
            from((x) => x === "ingen"),
            from((x) => x === null),
        ]) {
            const question = ask("matching", "lc-ending", {
                lat: seekers.lat,
                lng: seekers.lng,
            });
            expect(affectsArea(question)).toBe(false);
            const fits = async (same: boolean) =>
                new Set(
                    (
                        await stopsFitting(
                            answered(question, { same }),
                            stops,
                            signal,
                        )
                    ).map((x) => x.properties.id),
                );
            const [yes, no] = [await fits(true), await fits(false)];
            expect(yes.size + no.size).toBe(stops.length);
            expect(yes.size).toBeGreaterThan(1);
            for (const { id, name, lat, lng } of all.slice(0, 80)) {
                const answer = await determineHiderAnswer(
                    question,
                    {
                        ...INITIAL_HIDER,
                        enabled: true,
                        station: { id, name: name!, lat, lng },
                    },
                    1,
                    "kilometers",
                );
                expect([name, (answer as any).answerId]).toEqual([
                    name,
                    yes.has(id) ? "same" : "different",
                ]);
            }
            expect((await findReference(question))!.name).toContain(
                seekers.name!,
            );
            expect(await findPinZone(question)).not.toBeNull();
        }
        useCustomStations.set(false);
        customStations.set([]);
    });
});

describe("a stored regional question", () => {
    it("has its subject, name and place in every list", async () => {
        setHouseRules(ON);
        for (const { id, kinds } of lake.questions!) {
            for (const { kind } of kinds) {
                const question = ask(kind, id);
                expect(subjectOf(question)).toBe(`${kind}:${id}`);
                expect(valueOf(question.data)).toBe(`local:${id}`);
                const { line } = findCategory(kind, `local:${id}`);
                expect(questionTitle(question)).toMatch(
                    kind === "tentacles" ? `${line} within ` : /: /,
                );
                expect(pasted(question, "Same")).not.toMatch(/local|undefined/);
                const again = questionSchema.parse(
                    JSON.parse(JSON.stringify(question)),
                );
                expect(again.data).toEqual(question.data);
            }
        }
        const castle = await findReference(ask("matching", "lc-castle"));
        expect(file.points.castle.map((x) => x[1])).toContain(castle!.name);
        const shore = await findReference(ask("measuring", "lc-shore"));
        expect(shore).toMatchObject({ name: "Lake shore", point: null });
    });

    it("keeps kind and id together when two seekers edit it", () => {
        const base = ask("matching", "lc-castle");
        const mine = { ...base, data: { ...base.data, lat: 47.7 } };
        const theirs = {
            ...base,
            data: { ...base.data, type: "park-full", local: undefined },
        };
        const { value } = mergeQuestion(base, mine, theirs)!;
        expect((value as any).data).toMatchObject({
            lat: 47.7,
            type: "park-full",
        });
        expect((value as any).data.local).toBeUndefined();
    });

    it("of a newer app stays readable", async () => {
        const question = questionSchema.parse({
            id: "matching",
            key: 0.5,
            data: { ...town, type: "local", local: "xx-new", answered: false },
        });
        expect(questionTitle(question)).toBe("Matching: Regional question");
        const answer = await determineHiderAnswer(
            question,
            hiderAt(town),
            1,
            "kilometers",
        );
        expect(answer.status).toBe("unknown");
    });
});

describe("what is shown", () => {
    const html = (component: unknown, props: object = {}) =>
        renderToStaticMarkup(
            createElement(component as ComponentType<object>, props),
        );

    it("has its questions among those of their kind, only there", () => {
        const kinds = [
            "questions",
            "matching",
            "measuring",
            "tentacles",
            "photos",
        ] as const;
        const page = (kind: (typeof kinds)[number]) =>
            renderToStaticMarkup(RULE_PAGES[kind]!.content as any);
        expect(page("questions")).toContain("Lake Constance");
        for (const kind of kinds.slice(1)) {
            expect(page(kind)).not.toContain("Lake Constance");
        }
        setHouseRules(ON);
        const own = {
            matching: "Place name ending",
            measuring: "Lake shore",
            tentacles: "Breweries",
            photos: "A bakery counter",
        };
        for (const [kind, name] of Object.entries(own)) {
            expect(page(kind as keyof typeof own)).toContain(name);
        }
        // Each in the group of its reach
        const all = page("tentacles");
        const large = all.indexOf("Large, within 25 km");
        // Without those folded away, which are not asked this far at first
        const usual = (part: string) => part.split("Others within")[0];
        const [near, far] = [usual(all), usual(all.slice(large))];
        expect(near).toContain("Döner places");
        expect(near).not.toContain("Breweries");
        expect(far).toContain("Breweries");
        setHouseRules({
            ...ON,
            tentacleNear: { value: 3, unit: "kilometers" },
        });
        // They follow the distance of the house rules
        expect(page("tentacles")).toContain("Small, within 3 km");
        expect(page("tentacles")).not.toContain("2 km");
        goBerlin();
        for (const kind of kinds) {
            expect(page(kind)).not.toMatch(/Lake Constance|Döner|Breweries/);
        }
    });

    it("offers tentacles by how far they reach", () => {
        vi.stubGlobal("document", { querySelector: () => null });
        const km = (value: number) => ({ value, unit: "kilometers" }) as const;
        const both = tentaclesByReach("metric", "large", ON);
        expect(both.map((x) => x.distance)).toEqual([km(2), km(25)]);
        expect(both[0].kinds).toContain("local:lc-doner");
        expect(both[1].kinds).toContain("local:lc-brewery");
        // Titles in the order shown, each with what stands under it
        const menu = (rules: HouseRules) => {
            setHouseRules(rules);
            const text = html(CategoryGrid, {
                kind: "tentacles",
                onPick: () => {},
            });
            return Object.fromEntries(
                text
                    .split('role="group" aria-label="')
                    .slice(1)
                    .map((x) => [x.slice(0, x.indexOf('"')), x]),
            );
        };
        edition.set("metric");
        recentCategories.set({ tentacles: ["zoo"] });
        const all = menu(ON);
        expect(Object.keys(all)).toEqual([
            "Recently used",
            "Within 2 km",
            "Within 25 km",
        ]);
        // Places of your own, once switched on
        const drawn = { picks: { "tentacles:custom": true } };
        expect(Object.keys(menu({ ...ON, ...drawn }))).toContain(
            "Custom, within 25 km",
        );
        expect(all["Recently used"]).toContain("Zoos, 25 km");
        expect(all["Within 2 km"]).toMatch(/Museums.*Döner places/);
        expect(all["Within 2 km"]).not.toMatch(/Breweries|Zoos/);
        expect(all["Within 25 km"]).toMatch(/Zoos.*Breweries/);
        // The distances of the house rules, for the regional ones as well
        const changed = menu({
            ...ON,
            tentacleNear: km(3),
            tentacleFar: km(20),
        });
        expect(changed["Within 3 km"]).toMatch(/Museums.*Döner places/);
        expect(changed["Within 20 km"]).toMatch(/Zoos.*Breweries/);
        // Small ones only, in the usual groups
        const near: HouseRules = { ...ON, tentacles: "near" };
        const small = menu(near);
        expect(Object.keys(small)).toEqual([
            "Natural",
            "Places of interest",
            "Public utilities",
        ]);
        expect(Object.keys(menu({ ...near, ...drawn }))).toContain("Custom");
        expect(JSON.stringify(small)).toContain("Döner places");
        expect(JSON.stringify(small)).not.toMatch(/Breweries|Zoos|Within/);
        expect(
            list(near)
                .filter((x) => x.type === "tentacles")
                .every((x) => x.name.endsWith("within 2 km")),
        ).toBe(true);
        recentCategories.set({});
        vi.unstubAllGlobals();
    });

    it("draws a card for each kind", () => {
        vi.stubGlobal("document", { querySelector: () => null });
        setHouseRules(ON);
        const cards = {
            matching: MatchingQuestionComponent,
            measuring: MeasuringQuestionComponent,
            tentacles: TentacleQuestionComponent,
        };
        for (const { id, kinds } of lake.questions!) {
            for (const { kind } of kinds) {
                const question = ask(kind, id);
                questions.set([question] as any);
                const text = html(cards[kind], {
                    data: question.data,
                    questionKey: question.key,
                });
                expect(text).toContain(findCategory(kind, `local:${id}`).line);
                expect(text).not.toContain("undefined");
            }
        }
        vi.unstubAllGlobals();
    });
});
