import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadStations } = vi.hoisted(() => ({ loadStations: vi.fn() }));
vi.mock("@/maps/stations", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/stations")>()),
    loadStations,
}));

import { findRuledOut } from "@/components/hider/ruledOut";
import { computeZones } from "@/components/hider/zones";
import {
    hidingRadius,
    hidingRadiusUnits,
    mapGeoJSON,
    questions,
} from "@/lib/context";
import { affectsArea } from "@/maps/answers";
import { BLANK_GEOJSON } from "@/maps/api";
import { combineAreas, computeQuestionArea } from "@/maps/engine";
import { holedMask } from "@/maps/geo-utils";
import { questionSchema } from "@/maps/schema";

const AREA = turf.featureCollection([
    turf.bboxPolygon([5.5, 49.3, 6.7, 49.9]),
]) as any;
const signal = new AbortController().signal;

/** So many kilometres east of the middle. */
const east = (km: number) =>
    turf.destination([6, 49.6], km, 90).geometry.coordinates;

const place = (name: string, km: number) =>
    ({
        ...turf.point(east(km)),
        properties: { id: `node/${name}`, name, railway: "station" },
    }) as any;

/** Within 5 km of a point so far east, or not. */
const radar = (key: number, km: number, within = true, more = {}) => {
    const [lng, lat] = east(km);
    return questionSchema.parse({
        id: "radius",
        key,
        data: {
            lat,
            lng,
            radius: 5,
            unit: "kilometers",
            within,
            answered: true,
            submittedAt: key,
            ...more,
        },
    }) as any;
};

const names = (groups: any[]) =>
    groups.map((group) => [
        group.question.key,
        group.stations.map((x: any) =>
            x.earlier
                ? `${x.place.properties.name}, place ${x.earlier.key}`
                : x.place.properties.name,
        ),
    ]);

const run = async (stations: any[], asked: any[]) => {
    loadStations.mockResolvedValue(stations);
    questions.set(asked);
    const counted = asked.filter((x) => affectsArea(x) && !x.data.hidden);
    const left = combineAreas(
        AREA,
        await Promise.all(
            counted.map((x) => computeQuestionArea(x, AREA, signal)),
        ),
    );
    const mask = left
        ? turf.featureCollection([holedMask(left)!])
        : BLANK_GEOJSON;
    const { circles } = await computeZones(mask, signal);
    const found = await findRuledOut(circles, signal);
    return {
        left: circles.map((x) => x.properties.properties.name),
        byLocation: names(found.byLocation),
        fully: names(found.fully),
    };
};

beforeEach(() => {
    hidingRadius.set(1);
    hidingRadiusUnits.set("kilometers");
    mapGeoJSON.set(AREA);
});

describe("the stations ruled out", () => {
    it("are split by whether part of the zone is left", async () => {
        expect(
            await run(
                [place("In", 0), place("Edge", 5.5), place("Far", 9)],
                [radar(1, 0)],
            ),
        ).toEqual({
            left: ["In"],
            byLocation: [[1, ["Edge"]]],
            fully: [[1, ["Far"]]],
        });
    });

    it("belong to the first question in the order asked", async () => {
        const found = await run(
            [place("In", 0), place("Both", 12), place("Second", -4)],
            // The list is not in that order
            [radar(2, 3), radar(1, 0)],
        );
        expect(found.left).toEqual(["In"]);
        expect(found.fully).toEqual([
            [1, ["Both"]],
            [2, ["Second"]],
        ]);
        expect(found.byLocation).toEqual([]);
    });

    it("are out fully once two questions together leave nothing", async () => {
        // Each leaves its own side of the zone, of which nothing is in both
        const found = await run(
            [place("Middle", 0)],
            [radar(1, -5.3), radar(2, 5.3)],
        );
        expect(found).toEqual({
            left: [],
            byLocation: [],
            fully: [[2, ["Middle, place 1"]]],
        });
    });

    it("wait for the last location of a station", async () => {
        const several = (name: string, ...at: number[]) => {
            const stops = at.map((km, i) => place(`${name}${i}`, km));
            return { ...place(name, at[0]), stops };
        };
        const found = await run(
            [
                several("Late", 9, 3),
                several("Half", 9, 5.5),
                several("Kept", 9, -3),
            ],
            [radar(1, 0), radar(2, 3, false)],
        );
        expect(found.left).toEqual(["Kept"]);
        expect(found.byLocation).toEqual([]);
        // Of the second location of Half nothing is left after question 2
        expect(found.fully).toEqual([[2, ["Late", "Half, place 1"]]]);

        const first = await run([several("Half", 9, 5.5)], [radar(1, 0)]);
        expect(first.byLocation).toEqual([[1, ["Half"]]]);
        expect(first.fully).toEqual([]);
    });

    it("are out fully by a name, wherever the hiders stand", async () => {
        const [lng, lat] = east(0);
        const letter = questionSchema.parse({
            id: "matching",
            key: 1,
            data: {
                lat,
                lng,
                type: "same-first-letter-station",
                same: true,
                answered: true,
                submittedAt: 1,
            },
        }) as any;
        const found = await run([place("Ab", 0), place("Bc", 2)], [letter]);
        expect(found).toEqual({
            left: ["Ab"],
            byLocation: [],
            fully: [[1, ["Bc"]]],
        });
    });

    it("leave out what no counted question ruled out", async () => {
        const off = place("Off the map", 500);
        expect(await run([place("In", 0), off], [])).toMatchObject({
            byLocation: [],
            fully: [],
        });
        expect(
            await run(
                [place("In", 0), off, place("Far", 9)],
                [
                    radar(1, 0, true, { hidden: true }),
                    radar(2, 0, true, { answered: false }),
                    radar(3, 0),
                ],
            ),
        ).toEqual({ left: ["In"], byLocation: [], fully: [[3, ["Far"]]] });
    });

    it("stop when no longer wanted", async () => {
        loadStations.mockResolvedValue([place("Far", 9)]);
        questions.set([radar(1, 0)]);
        const controller = new AbortController();
        controller.abort();
        await expect(findRuledOut([], controller.signal)).rejects.toThrow();
    });
});
