import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadStations } = vi.hoisted(() => ({ loadStations: vi.fn() }));

vi.mock("@/maps/stations", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/stations")>()),
    loadStations,
}));

import { computeZones } from "@/components/hider/zones";
import { hidingRadius, hidingRadiusUnits, questions } from "@/lib/context";

const stop = (id: string, lng: number) => ({
    ...turf.point([lng, 49.6]),
    properties: { id, name: "Hamilius" },
});

/** Everything west of a longitude is ruled out. */
const ruledOutUntil = (lng: number) =>
    turf.featureCollection([turf.bboxPolygon([5, 49, lng, 50])]);

describe("a station with several locations", () => {
    beforeEach(() => {
        const stops = [stop("node/1", 6.1), stop("node/2", 6.11)];
        loadStations.mockResolvedValue([{ ...stops[0], stops }]);
        questions.set([]);
        hidingRadius.set(300);
        hidingRadiusUnits.set("meters");
    });

    const zones = async (lng: number) =>
        (await computeZones(ruledOutUntil(lng), new AbortController().signal))
            .circles;

    it("covers the area around all of them", async () => {
        const [zone, ...others] = await zones(6);
        expect(others).toEqual([]);
        expect(zone.properties.stops).toHaveLength(2);
        for (const lng of [6.1, 6.11]) {
            expect(turf.booleanPointInPolygon([lng, 49.6], zone)).toBe(true);
        }
    });

    it("stays possible with the locations that are left", async () => {
        const [zone] = await zones(6.105);
        expect(zone.properties.properties.id).toBe("node/1");
        expect(zone.properties.stops).toBeUndefined();
        expect(zone.properties.geometry.coordinates[0]).toBe(6.11);
        expect(turf.booleanPointInPolygon([6.1, 49.6], zone)).toBe(false);
    });

    it("is ruled out once none is left", async () => {
        expect(await zones(6.2)).toEqual([]);
    });
});
