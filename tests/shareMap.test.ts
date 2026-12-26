import * as turf from "@turf/turf";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    disabledStations,
    hidingRadius,
    hidingRadiusUnits,
    hidingZone,
    polyGeoJSON,
    questions,
} from "@/lib/context";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import {
    compareAreas,
    compareQuestions,
    copyQuestion,
    pairEffect,
} from "@/lib/share/compare";
import {
    createAnswerLink,
    createMapLink,
    createQuestionLink,
    createRoomLink,
    LinkTooLongError,
    openLink,
    parseLink,
    setLinkBaseUrl,
} from "@/lib/share/links";
import {
    applyMapState,
    mapBackup,
    MapDataError,
    type MapState,
    parseMapState,
    readMapState,
    replaceMap,
    serializeMapState,
    undoReplace,
} from "@/lib/share/mapState";
import { compress } from "@/lib/utils";
import { questionSchema } from "@/maps/schema";

const box = (w = 6, e = 6.3) =>
    turf.featureCollection([turf.bboxPolygon([w, 49.5, e, 49.7])]);

const radius = (key: number, data: Record<string, unknown> = {}) =>
    questionSchema.parse({
        id: "radius",
        key,
        data: { lat: 49.6, lng: 6.1, radius: 3, unit: "miles", ...data },
    });

const location = {
    type: "Feature",
    geometry: { type: "Point", coordinates: [6.13, 49.61] },
    properties: { osm_id: 1, osm_type: "R", name: "Town" },
};

const polygonState = (): MapState =>
    parseMapState({ ...box(), questions: [radius(0.25)] });

const open = async (link: string) => openLink(parseLink(link)!);

beforeEach(() => {
    // Tests never talk to the real sharing service.
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
    setLinkBaseUrl("https://example.test/app/");
    applyMapState(polygonState());
    mapBackup.set(null);
});

afterEach(() => {
    vi.unstubAllGlobals();
    hider.set(INITIAL_HIDER);
});

describe("map state", () => {
    it("opens old exports with missing fields", () => {
        const old = parseMapState(
            JSON.stringify({
                ...location,
                properties: {
                    ...location.properties,
                    isHidingZone: true,
                    questions: [{ id: "radius", data: { lat: 1, lng: 2 } }],
                },
            }),
        );
        expect(old.area.location?.properties).not.toHaveProperty("questions");
        expect(old.area.additionalLocations).toEqual([]);
        expect(old.questions).toHaveLength(1);
        expect(old.stations.disabledStations).toEqual([]);
        expect(old.stations.hidingRadius).toBe(0.5);

        const bare = parseMapState(box());
        expect(bare.area.polygon?.features).toHaveLength(1);
        expect(bare.questions).toEqual([]);
        expect(parseMapState(box().features[0]).area.polygon).not.toBeNull();
    });

    it("rejects invalid data", () => {
        for (const bad of [
            "nonsense",
            "{}",
            "[]",
            "null",
            { type: "FeatureCollection", features: [] },
            { ...box(), questions: [{ id: "nope" }] },
            {
                ...location,
                properties: { osm_id: "1);out;", osm_type: "R" },
            },
        ]) {
            expect(() => parseMapState(bad)).toThrow(MapDataError);
        }
    });

    it("round trips both forms, keeping units", () => {
        hidingRadius.set(2);
        hidingRadiusUnits.set("kilometers");
        disabledStations.set(["node/1"]);
        const state = readMapState();
        expect(parseMapState(serializeMapState(state))).toEqual(state);
        // The export the app already makes opens too
        expect(parseMapState(JSON.stringify(hidingZone.get()))).toEqual(state);

        const located = parseMapState({
            ...location,
            alternateLocations: [{ added: false, base: false, location }],
            hidingRadiusUnits: "meters",
        });
        expect(parseMapState(serializeMapState(located))).toEqual(located);
    });

    it("can undo a replacement", () => {
        const before = readMapState();
        replaceMap(parseMapState(box(7, 8)));
        expect(questions.get()).toEqual([]);
        expect(undoReplace()).toBe(true);
        expect(readMapState()).toEqual(before);
        expect(undoReplace()).toBe(false);
    });

    it("never contains hider data", async () => {
        hider.set({
            enabled: true,
            station: {
                id: "SECRET_ID",
                name: "SECRET_NAME",
                lat: 11.111,
                lng: 22.222,
            },
            spot: { lat: 33.333, lng: 44.444, updatedAt: 1 },
            endgame: "on",
            basisOverrides: { 0.25: "spot" },
            sent: {
                0.25: {
                    answerId: "SECRET_ANSWER",
                    label: "SECRET_LABEL",
                    basis: "spot",
                    at: 1,
                    questionHash: "SECRET_HASH",
                },
            },
        });
        const dirty = questions.get()[0];
        (dirty.data as any).hiderSpot = "SECRET_EXTRA";

        const state = readMapState();
        const outputs = [
            serializeMapState(state),
            serializeMapState(
                parseMapState({
                    ...box(),
                    hider: hider.get(),
                    isHiderMode: { latitude: 55.555, longitude: 66.666 },
                }),
            ),
        ];
        for (const link of [
            await createMapLink(state),
            await createQuestionLink(dirty),
        ]) {
            outputs.push(JSON.stringify(await open(link)));
        }
        for (const output of outputs) {
            expect(output).not.toMatch(
                /SECRET|11\.111|33\.333|55\.555|basisOverrides|isHiderMode/,
            );
        }
    });
});

describe("links", () => {
    it("round trips maps, questions, answers and rooms", async () => {
        const state = readMapState();
        const map = await createMapLink(state);
        expect(map).toMatch(/^https:\/\/example\.test\/app\/#m=/);
        expect(await open(map)).toEqual({ kind: "map", state });

        const question = questions.get()[0];
        expect(await open(await createQuestionLink(question))).toEqual({
            kind: "question",
            question,
        });
        expect(
            await open(await createAnswerLink(0.25, "yes", "Inside", "h")),
        ).toEqual({
            kind: "answer",
            questionKey: 0.25,
            answerId: "yes",
            label: "Inside",
            questionHash: "h",
        });
        const key = "k".repeat(22);
        expect(await open(createRoomLink("abc", key))).toEqual({
            kind: "room",
            id: "abc",
            key,
        });
        expect(parseLink(`https://x.test/#s=abc.${key}`)?.kind).toBe(
            "snapshot",
        );
    });

    it("reads old query links", async () => {
        const text = JSON.stringify(hidingZone.get());
        for (const query of [
            `hz=${btoa(text)}`,
            `hzc=${await compress(text)}`,
        ]) {
            const opened = await open(`https://x.test/?${query}`);
            expect(opened).toEqual({ kind: "map", state: readMapState() });
        }
        for (const query of ["pb=abc", "url=https://x.test/a.json"]) {
            const link = parseLink(`https://x.test/?${query}`)!;
            expect(link.kind).toBe("unsupported");
            await expect(openLink(link)).rejects.toThrow("no longer supported");
        }
    });

    it("asks for a file when the map is too large", async () => {
        polyGeoJSON.set(turf.randomPolygon(1, { num_vertices: 2000 }) as any);
        await expect(createMapLink(readMapState())).rejects.toThrow(
            LinkTooLongError,
        );
    });

    it("rejects malformed links", async () => {
        expect(parseLink("https://x.test/")).toBeNull();
        expect(parseLink("https://x.test/#section")).toBeNull();
        for (const hash of [
            "s=abc",
            "r=abc.short",
            "m=",
            "m=!!",
            "m=AAAA",
            "q=abcdefg",
            `a=${await compress("{}")}`,
            `q=${await compress("not json")}`,
            `m=${await compress("{}")}`,
        ]) {
            await expect(open(`https://x.test/#${hash}`)).rejects.toThrow();
        }
    });
});

describe("comparing", () => {
    it("matches questions by key, then content", () => {
        const mine = [
            radius(1),
            radius(2, { lng: 6.2 }),
            radius(3, { radius: 5 }),
            radius(4, { radius: 9 }),
        ];
        const theirs = [
            radius(1, { color: "red", collapsed: true, drag: false }),
            radius(20, { lng: 6.2 }),
            radius(3, { radius: 6, within: false, lat: 49.65 }),
            radius(5, { radius: 8 }),
        ];
        const result = compareQuestions(mine, theirs);
        expect(result.same.map((p) => p.theirs.key)).toEqual([1, 20]);
        expect(result.onlyMine.map((q) => q.key)).toEqual([4]);
        expect(result.onlyTheirs.map((q) => q.key)).toEqual([5]);
        expect(result.different).toHaveLength(1);
        expect(result.different[0].differs.sort()).toEqual([
            "answer",
            "location",
            "settings",
        ]);
    });

    it("splits the remaining areas", async () => {
        const mine = parseMapState({ ...box(), questions: [radius(1)] });
        const theirs = parseMapState(box());
        const result = await compareAreas(mine, theirs);
        expect(result.gameAreaDiffers).toBe(false);
        expect(result.onlyMine).toBeNull();
        expect(result.share.both + result.share.onlyTheirs).toBeCloseTo(1);
        expect(result.remaining.theirs).toBeCloseTo(1);
        expect(result.remaining.mine).toBeLessThan(1);

        const apart = await compareAreas(mine, parseMapState(box(7, 7.3)));
        expect(apart.gameAreaDiffers).toBe(true);
        expect(apart.both).toBeNull();
    });

    it("copies a question, keeping its key", () => {
        copyQuestion(radius(0.25, { radius: 7 }));
        copyQuestion(radius(9));
        expect(questions.get().map((q) => q.key)).toEqual([0.25, 9]);
        expect((questions.get()[0].data as any).radius).toBe(7);
    });

    it("pairs the same question with pins a little apart", () => {
        const mine = [radius(1), radius(2, { lng: 6.2 })];
        const theirs = [
            radius(11, { lng: 6.201, within: false }),
            radius(12, { lng: 6.101, radius: 4.828032, unit: "kilometers" }),
        ];
        const result = compareQuestions(mine, theirs);
        expect(result.onlyMine).toEqual([]);
        expect(result.onlyTheirs).toEqual([]);
        expect(result.different.map((p) => [p.mine.key, p.theirs.key])).toEqual(
            expect.arrayContaining([
                [1, 12],
                [2, 11],
            ]),
        );
        const first = result.different.find((p) => p.mine.key === 1)!;
        expect(first.differs).toEqual(["location"]);
        expect(first.distance).toBeGreaterThan(60);
        expect(first.distance).toBeLessThan(85);
    });

    it("never pairs pins which are too far apart", () => {
        const small = { radius: 500, unit: "meters" };
        const thermometer = (key: number, lngB: number) =>
            questionSchema.parse({
                id: "thermometer",
                key,
                data: { latA: 49.6, lngA: 6.1, latB: 49.6, lngB },
            });
        const result = compareQuestions(
            [radius(1), radius(2, small), thermometer(3, 6.2)],
            [
                radius(11, { lng: 6.13 }),
                radius(12, { ...small, lng: 6.105 }),
                thermometer(13, 6.23),
            ],
        );
        expect(result.different).toEqual([]);
        expect(result.onlyMine).toHaveLength(3);
        expect(result.onlyTheirs).toHaveLength(3);
    });

    it("replaces my question with theirs, without a duplicate", () => {
        questions.set([radius(1, { color: "gold" }), radius(2)]);
        copyQuestion(radius(11, { lng: 6.101, color: "red" }), 1);
        expect(questions.get().map((q) => q.key)).toEqual([1, 2]);
        expect(questions.get()[0].data).toMatchObject({
            lng: 6.101,
            color: "gold",
        });
    });

    it("works out what their pin would change", async () => {
        const mine = parseMapState({ ...box(), questions: [radius(1)] });
        const moved = radius(11, { lng: 6.11 });
        const theirs = parseMapState({ ...box(), questions: [moved] });
        const base = await compareAreas(mine, theirs);
        const pair = { mine: mine.questions[0], theirs: moved };

        // A 4.8 km circle moved by 720 m: about 2 * r * d on each side
        const effect = await pairEffect(base, mine.questions, pair);
        expect(effect.size).toBe("real");
        expect(effect.lost / 1e6).toBeGreaterThan(6);
        expect(effect.lost / 1e6).toBeLessThan(8);
        expect(effect.gained / effect.lost).toBeCloseTo(1, 1);
        expect(effect.after).toBeCloseTo(effect.before, 3);
        expect(effect.removed).not.toBeNull();

        const none = await pairEffect(base, mine.questions, {
            mine: pair.mine,
            theirs: pair.mine,
        });
        expect(none.size).toBe("none");
    });
});
