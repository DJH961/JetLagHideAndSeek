import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { answerOptions } from "@/components/cards/answerLabels";
import { defaultZoneLevel, zoneNoun } from "@/lib/areas";
import { mapGeoJSON, polyGeoJSON } from "@/lib/context";
import { catalog } from "@/lib/game/catalog";
import { DEFAULT_RULES } from "@/lib/game/model";
import { lengthStart } from "@/lib/game/rules";
import { type HiderState, INITIAL_HIDER } from "@/lib/hider";
import { answerText } from "@/lib/share/send";
import {
    answerChoices,
    currentAnswerId,
    possibleAnswers,
} from "@/maps/answers";
import { isHonorary } from "@/maps/api/constants";
import { computeQuestionArea, type MapArea } from "@/maps/engine";
import { decodeHeight, pictures } from "@/maps/heights";
import { determineHiderAnswer } from "@/maps/hiderAnswer";
import { cellAround } from "@/maps/questions/matching";
import { findReference } from "@/maps/reference";
import { type Question, questionSchema } from "@/maps/schema";

const AT = { lat: 50.05, lng: 10.05 };
let spare = 0;
let found: any[] = [];
let coast: number[][] = [];
/** A new area each time, as answers of the map server are kept. */
const play = (elements: any[], shore: number[][] = []) => {
    spare += 0.001;
    found = elements;
    coast = shore;
    const area = turf.featureCollection([
        turf.bboxPolygon([10, 50 - spare, 10.1, 50.1]),
    ]) as MapArea;
    mapGeoJSON.set(area);
    polyGeoJSON.set(area as any);
    return area;
};
const place = (id: number, lng: number, lat: number, tags = {}) => ({
    type: "node",
    id,
    lat,
    lon: lng,
    tags: { name: `P${id}`, ...tags },
});
const ask = (id: string, data: object) =>
    questionSchema.parse({ id, data: { ...AT, answered: false, ...data } });
const patched = (question: Question, patch: object) =>
    ({ ...question, data: { ...question.data, ...patch } }) as Question;
const answerAt = (question: Question, lng: number, lat: number) =>
    determineHiderAnswer(
        question,
        {
            ...INITIAL_HIDER,
            endgame: "off",
            station: { id: "node/1", name: "Here", lat, lng },
        } as HiderState,
        0.5,
        "kilometers",
    );
const has = (area: any, lng: number, lat: number) =>
    !!area && turf.booleanPointInPolygon([lng, lat], area);

beforeEach(() => {
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url: any) =>
            String(url).includes("coastline")
                ? Response.json(
                      turf.featureCollection([turf.lineString(coast)]),
                  )
                : Response.json({ elements: found }),
        ),
    );
});

/** Land west of 10.02, or far to the west of the area. */
const shoreAt = (lng: number) => [
    [5, 45],
    [lng, 45],
    [lng, 55],
    [5, 55],
    [5, 45],
];

describe("there is none", () => {
    it.each([
        ["matching", "museum-full"],
        ["matching", "airport"],
        ["measuring", "museum-full"],
        ["measuring", "highspeed-measure-shinkansen"],
        ["measuring", "coastline"],
        ["measuring", "water"],
    ])("is the answer to %s %s, and keeps the map", async (id, type) => {
        const area = play([], shoreAt(7));
        const question = ask(id, { type });
        expect(await answerAt(question, 10.02, 50.02)).toMatchObject({
            status: "ok",
            answerId: "none",
            label: "There is none",
        });
        const [only, ...others] = await possibleAnswers(question, area);
        expect(others).toEqual([]);
        expect(only.id).toBe("none");
        const answered = patched(question, only.patch);
        expect(currentAnswerId(answered)).toBe("none");
        expect(answerText(answered)).toBe("There is none");
        expect(
            turf.area((await computeQuestionArea(answered, area))!),
        ).toBeCloseTo(turf.area(area), -2);
    });

    it("is not offered where there is one", async () => {
        const area = play([place(1, 10.02, 50.02), place(2, 10.08, 50.08)]);
        const question = ask("matching", { type: "museum-full" });
        const answers = await possibleAnswers(question, area);
        expect(answers.map((x) => x.id)).toEqual(["same", "different"]);
        // But hiders can always say so, and take it back
        const all = await answerChoices(question);
        expect(all.map((x) => x.id)).toEqual(["same", "different", "none"]);
        const none = patched(question, all[2].patch);
        expect(currentAnswerId(none)).toBe("none");
        expect(currentAnswerId(patched(none, all[0].patch))).toBe("same");
        // A question about something else forgets it
        const other = patched(none, { type: "street" });
        expect(currentAnswerId(other)).toBe("same");
    });

    it("counts a coast in the area", async () => {
        const area = play([], shoreAt(10.02));
        const answers = await possibleAnswers(
            ask("measuring", { type: "coastline" }),
            area,
        );
        expect(answers.map((x) => x.id)).toEqual(["closer", "further"]);
    });
});

describe("new questions", () => {
    it("asks for the nearest body of water", async () => {
        const pond = {
            type: "way",
            id: 5,
            tags: { name: "Pond", natural: "water" },
            nodes: [1, 2, 3, 1],
            geometry: [
                [10.02, 50.05],
                [10.03, 50.05],
                [10.03, 50.06],
                [10.02, 50.05],
            ].map(([lon, lat]) => ({ lat, lon })),
        };
        const area = play([pond], shoreAt(7));
        const question = ask("measuring", { type: "water" });
        expect(await answerAt(question, 10.035, 50.055)).toMatchObject({
            answerId: "closer",
        });
        expect(await answerAt(question, 10.09, 50.055)).toMatchObject({
            answerId: "further",
        });
        // On the water
        expect(await answerAt(question, 10.028, 50.0555)).toMatchObject({
            answerId: "closer",
        });
        const [closer, further] = await possibleAnswers(question, area);
        expect(has(closer.area, 10.035, 50.055)).toBe(true);
        expect(has(further.area, 10.035, 50.055)).toBe(false);
        expect(has(further.area, 10.09, 50.055)).toBe(true);
    });

    it("compares the height above the sea", async () => {
        const area = play([]);
        // Higher and higher to the east
        const tile = (x: number) => {
            const data = new Uint8ClampedArray(256 * 256 * 4);
            for (let i = 0; i < 256 * 256; i++) {
                const metres = 32768 + (x % 64) * 256 + (i % 256);
                data[i * 4] = Math.floor(metres / 256);
                data[i * 4 + 1] = metres % 256;
            }
            return data;
        };
        expect(decodeHeight(128, 10, 128)).toBe(10.5);
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string) => new Response(url.split("/").at(-2))),
        );
        vi.spyOn(pictures, "read").mockImplementation(async (x) =>
            tile(Number(await x.text())),
        );
        const question = ask("measuring", { type: "sea-level" });
        expect(await answerAt(question, 10.01, 50.05)).toMatchObject({
            answerId: "closer",
        });
        expect(await answerAt(question, 10.09, 50.05)).toMatchObject({
            answerId: "further",
        });
        const [closer, further] = await possibleAnswers(question, area);
        expect(has(closer.area, 10.01, 50.05)).toBe(true);
        expect(has(closer.area, 10.09, 50.05)).toBe(false);
        expect(has(further.area, 10.09, 50.05)).toBe(true);
        expect((await findReference(question))!.name).toMatch(/above the sea/);
    });

    it("leaves the street to the hiders", async () => {
        const area = play([]);
        const question = ask("matching", { type: "street" });
        expect(await answerAt(question, 10.02, 50.02)).toMatchObject({
            status: "unknown",
            message: expect.stringContaining("Look at the map"),
        });
        for (const { area: left } of await possibleAnswers(question, area)) {
            expect(turf.area(left!)).toBeCloseTo(turf.area(area), -2);
        }
    });
});

describe("places which count", () => {
    it("leaves out honorary consulates", () => {
        expect(isHonorary({ consulate: "honorary_consul" })).toBe(true);
        expect(isHonorary({ name: "Schwedisches Honorarkonsulat" })).toBe(true);
        expect(isHonorary({ consulate: "consulate_general" })).toBe(false);
        expect(isHonorary({ name: "Konsulat" })).toBe(false);
    });

    it("leaves tentacles outside the game area out", async () => {
        const area = play([
            place(1, 10.09, 50.05, { tourism: "museum" }),
            place(2, 10.11, 50.05, { tourism: "museum" }),
        ]);
        const question = ask("tentacles", {
            lng: 10.08,
            locationType: "museum",
            radius: 5,
            unit: "kilometers",
        });
        const answers = await possibleAnswers(question, area);
        expect(answers.map((x) => x.label)).toEqual(["P1", "Not within reach"]);
    });

    it("cuts nothing where there is nothing to name", async () => {
        const area = play([]);
        const question = ask("tentacles", {
            locationType: "museum",
            radius: 1,
            unit: "kilometers",
        });
        const none = patched(question, { location: false, answered: true });
        expect(has(await computeQuestionArea(none, area), 10.05, 50.05)).toBe(
            true,
        );
    });

    it("finds the same cell among many places", () => {
        let seed = 5;
        const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
        const all = turf.featureCollection(
            Array.from({ length: 900 }, () =>
                turf.point([10 + next(), 50 + next()]),
            ),
        );
        for (const at of [
            [10.5, 50.5],
            [10.01, 50.01],
        ] as [number, number][]) {
            const cell: any = cellAround(all, at);
            const nearest = turf.nearestPoint(at, all).geometry.coordinates;
            for (let i = 0; i < 400; i++) {
                const p = [
                    at[0] + (next() - 0.5) * 0.1,
                    at[1] + (next() - 0.5) * 0.1,
                ];
                const own = turf.nearestPoint(p, all).geometry.coordinates;
                expect(turf.booleanPointInPolygon(p, cell)).toBe(
                    own.join() === nearest.join(),
                );
            }
        }
    });
});

describe("questions of the show", () => {
    const subjects = (extras?: boolean) =>
        catalog("metric", "medium", AT, undefined, {
            ...DEFAULT_RULES,
            extras,
        }).map((x) => x.subject);

    it("are in play unless a rule leaves them out", () => {
        expect(subjects()).toContain("measuring:mcdonalds");
        const gone = subjects().filter((x) => !subjects(false).includes(x));
        expect(
            new Set(gone.map((x) => x.split(":").slice(0, 2).join(":"))),
        ).toEqual(
            new Set([
                "matching:major-city",
                "matching:letter-zone",
                "matching:same-mode",
                "matching:same-first-letter-station",
                "measuring:city",
                "measuring:mcdonalds",
                "measuring:seven11",
            ]),
        );
    });

    it("decide whether a name's length is compared or only the same", () => {
        const options = (extras: boolean) =>
            answerOptions(
                ask("matching", {
                    type: "same-length-station",
                    ...lengthStart("same-length-station", { extras }),
                }),
            ).map((x) => x.id);
        expect(options(true)).toEqual(["shorter", "same", "longer"]);
        expect(options(false)).toEqual(["same", "different"]);
    });
});

it("knows the divisions at Lake Constance", () => {
    expect(defaultZoneLevel(47.66, 9.17, 3)).toBe(4);
    expect(zoneNoun(47.66, 9.17, 8)).toBe("municipality");
});
