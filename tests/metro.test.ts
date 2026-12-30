import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { mapGeoJSON } from "@/lib/context";
import { type HiderState, INITIAL_HIDER } from "@/lib/hider";
import { questionTitle } from "@/lib/share/send";
import { possibleAnswers } from "@/maps/answers";
import { computeQuestionArea, type MapArea } from "@/maps/engine";
import { determineHiderAnswer } from "@/maps/hiderAnswer";
import { metroAround } from "@/maps/metro";
import { edgeWarning, findPinZone } from "@/maps/reference";
import { type Question, questionSchema } from "@/maps/schema";

let spare = 0;
/** A new box each time, as answers of the map server are kept. */
const play = (elements: any[], east = 10.6) => {
    spare += 0.01;
    mapGeoJSON.set(
        turf.featureCollection([
            turf.bboxPolygon([9.4, 49.6 - spare, east, 50.4]),
        ]) as MapArea,
    );
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => Response.json({ elements })),
    );
};
const map = () => mapGeoJSON.get() as MapArea;

const way = (id: number, ...points: [lng: number, lat: number][]) => ({
    type: "way",
    id,
    geometry: points.map(([lon, lat]) => ({ lat, lon })),
});
const route = (
    id: number,
    ref: string,
    ways: number[],
    kind = "subway",
    stops: number[] = [],
) => ({
    type: "relation",
    id,
    tags: { type: "route", route: kind, ref },
    members: [
        ...ways.map((x) => ({ type: "way", ref: x, role: "" })),
        ...stops.map((x) => ({ type: "node", ref: x, role: "stop" })),
    ],
});

/* U1 and U2 share the track west of 10.0; then U1 goes north, U2 east. */
const CITY = [
    route(1, "U1", [1, 2]),
    route(2, "U2", [1, 3]),
    route(3, "U3", [4], "light_rail"),
    way(1, [9.9, 50], [10, 50]),
    way(2, [10, 50], [10, 50.05]),
    way(3, [10, 50], [10.1, 50]),
    way(4, [9.9, 50.08], [10.1, 50.08]),
];

const ask = () =>
    questionSchema.parse({
        id: "tentacles",
        data: {
            lat: 50,
            lng: 10,
            locationType: "metro",
            radius: 12,
            unit: "kilometers",
            answered: false,
        },
    });
const answered = (patch: object) => {
    const question = ask();
    return {
        ...question,
        data: { ...question.data, ...patch },
    } as Question;
};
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

beforeEach(() => play(CITY));

describe("metro lines", () => {
    it("answers with the closest track, or not within reach", async () => {
        expect(questionTitle(ask())).toBe("Metro lines within 12 km");
        expect(await answerAt(ask(), 10.05, 49.99)).toMatchObject({
            answerId: "subway U2",
            label: "Line U2",
            closeCall: false,
        });
        expect(await answerAt(ask(), 10.05, 50.09)).toMatchObject({
            answerId: "light_rail U3",
        });
        expect(await answerAt(ask(), 10.4, 50)).toMatchObject({
            answerId: "none",
        });
    });

    it("accepts every line of a shared track", async () => {
        expect(await answerAt(ask(), 9.95, 49.99)).toMatchObject({
            answerId: "subway U1",
            closeCall: true,
        });
        const all = await possibleAnswers(ask(), map());
        const other = all.find((x) => x.id === "subway U2")!;
        expect(
            await answerAt(answered(other.patch), 9.95, 49.99),
        ).toMatchObject({ answerId: "subway U2" });
        for (const id of ["subway U1", "subway U2"]) {
            const { area } = all.find((x) => x.id === id)!;
            expect(has(area, 9.95, 49.99)).toBe(true);
        }
    });

    it("never takes away where the answer is true", async () => {
        const all = await possibleAnswers(ask(), map());
        const u1 = all.find((x) => x.id === "subway U1")!.area;
        expect(has(u1, 10.05, 49.99)).toBe(false);
        let seed = 7;
        const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
        for (let i = 0; i < 150; i++) {
            const [lng, lat] = [9.8 + next() * 0.4, 49.88 + next() * 0.24];
            const answer: any = await answerAt(ask(), lng, lat);
            expect(answer.status).toBe("ok");
            if (answer.closeCall) continue;
            const { area } = all.find((x) => x.id === answer.answerId)!;
            expect(has(area, lng, lat)).toBe(true);
        }
    });

    it("takes nothing away when there is no line to name", async () => {
        play([]);
        expect(await answerAt(ask(), 10, 50)).toMatchObject({
            answerId: "none",
            reason: expect.stringContaining("no metro line"),
        });
        const none = answered({ answered: true, location: false });
        expect(has(await computeQuestionArea(none, map()), 10, 50)).toBe(true);
    });

    it("counts only track inside the game area", async () => {
        play(
            [...CITY, route(7, "U7", [7]), way(7, [10.05, 49.9], [10.1, 49.9])],
            10.02,
        );
        const net = await metroAround(ask().data as any);
        expect(net.lines.map((x) => x.id)).toEqual([
            "subway U1",
            "subway U2",
            "light_rail U3",
        ]);
        for (const { mid } of net.pieces) {
            expect(net.plane.fromPlane(mid)[0]).toBeLessThanOrEqual(10.02);
        }
    });

    it("gives no answer where a line lacks its track", async () => {
        const stop = { type: "node", id: 51, lat: 50.03, lon: 10.02 };
        play([...CITY, route(5, "U5", [], "subway", [51]), stop]);
        expect(await answerAt(ask(), 10.05, 49.99)).toMatchObject({
            status: "unknown",
            message: expect.stringContaining("track of Line U5"),
        });
    });

    it("leaves trams, trains and closed lines out", async () => {
        const closed = route(8, "U8", [3]);
        play([
            ...CITY,
            route(6, "6", [1], "tram"),
            route(9, "S1", [1], "train"),
            { ...closed, tags: { ...closed.tags, state: "construction" } },
        ]);
        const answers = await possibleAnswers(ask(), map());
        expect(answers.map((x) => x.id)).toEqual([
            "subway U1",
            "subway U2",
            "light_rail U3",
            "none",
        ]);
    });

    it("warns where a line is just outside the reach", async () => {
        play([route(1, "U1", [1]), way(1, [9.9, 50.018], [10.1, 50.018])]);
        const question = ask();
        const metres = 0.018 * 111_230;
        const near = {
            ...question,
            data: { ...question.data, radius: (metres - 20) / 1000 },
        } as Question;
        const zone = (await findPinZone(near))!;
        expect(zone.name).toBe("Nothing in reach");
        expect(edgeWarning(zone, "meters")).toMatch(
            /^Line U1 is only .* outside the reach\.$/,
        );
    });

    it("cuts nothing when the lines cannot be loaded", async () => {
        play([]);
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                throw new TypeError("offline");
            }),
        );
        const none = answered({ answered: true, location: false });
        await expect(computeQuestionArea(none, map())).rejects.toThrow();
        expect(await answerAt(ask(), 10, 50.01)).toMatchObject({
            status: "unknown",
        });
        // Back online it works at once
        play(CITY);
        const area = await computeQuestionArea(none, map());
        expect(has(area, 10, 50.01)).toBe(false);
    });
});
