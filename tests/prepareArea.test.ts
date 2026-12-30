import { beforeEach, describe, expect, it, vi } from "vitest";

const {
    determineMapBoundaries,
    preparePlaces,
    loadAllStations,
    loadStationSuperset,
    loadAhead,
} = vi.hoisted(() => ({
    determineMapBoundaries: vi.fn(),
    preparePlaces: vi.fn(),
    loadAllStations: vi.fn(),
    loadStationSuperset: vi.fn(),
    loadAhead: vi.fn(),
}));

vi.mock("@/maps/api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/api")>()),
    determineMapBoundaries,
    preparePlaces,
}));
vi.mock("@/lib/warmUp", () => ({ loadAhead }));
vi.mock("@/maps/stations", () => ({
    loadAllStations,
    loadStationSuperset,
    supersetBox: async () => null,
}));

import { displayHidingZonesOptions, polyGeoJSON } from "@/lib/context";
import {
    cancelPrepare,
    currentAreaKey,
    expandBbox,
    missingAhead,
    prepareArea,
    preparedArea,
    prepareRun,
} from "@/lib/prepareArea";

// Luxembourg City
const boundary = {
    type: "FeatureCollection",
    features: [
        {
            type: "Feature",
            properties: {},
            geometry: {
                type: "Polygon",
                coordinates: [
                    [
                        [6.07, 49.57],
                        [6.2, 49.57],
                        [6.2, 49.65],
                        [6.07, 49.65],
                        [6.07, 49.57],
                    ],
                ],
            },
        },
    ],
};

beforeEach(() => {
    determineMapBoundaries.mockReset().mockResolvedValue(boundary);
    loadAllStations.mockReset().mockResolvedValue([]);
    loadStationSuperset.mockReset().mockResolvedValue(undefined);
    loadAhead.mockReset().mockResolvedValue(true);
    missingAhead.set(null);
    polyGeoJSON.set(null);
    preparePlaces.mockReset().mockResolvedValue({ failed: [] });
    preparedArea.set(null);
    prepareRun.set(null);
    displayHidingZonesOptions.set(["[railway=station]"]);
});

describe("expandBbox", () => {
    it("adds the margin on every side", () => {
        const [w, s, e, n] = expandBbox([6.07, 49.57, 6.2, 49.65], 30);
        expect(s).toBeCloseTo(49.3, 1);
        expect(n).toBeCloseTo(49.92, 1);
        expect(w).toBeCloseTo(5.65, 1);
        expect(e).toBeCloseTo(6.62, 1);
    });
});

describe("prepareArea", () => {
    it("downloads everything and remembers the area", async () => {
        await prepareArea();

        const [types, bbox] = preparePlaces.mock.calls[0];
        expect(types).toHaveLength(11);
        expect(bbox[0]).toBeLessThan(6.07);
        expect(loadStationSuperset).toHaveBeenCalled();
        expect(loadAllStations).toHaveBeenCalled();
        expect(preparedArea.get()?.key).toBe(currentAreaKey.get());
        expect(prepareRun.get()?.failures).toBeUndefined();

        displayHidingZonesOptions.set(["[railway=tram_stop]"]);
        expect(preparedArea.get()?.key).toBe(currentAreaKey.get());
        polyGeoJSON.set(boundary as any);
        expect(preparedArea.get()?.key).not.toBe(currentAreaKey.get());
    });

    it("succeeds with the chosen stations when all types fail", async () => {
        loadStationSuperset.mockRejectedValue(new Error("too much"));
        await prepareArea();
        expect(loadAllStations).toHaveBeenCalled();
        expect(preparedArea.get()?.key).toBe(currentAreaKey.get());
    });

    it("is prepared without the heavy maps, but says so", async () => {
        loadAhead.mockResolvedValueOnce(false);
        await prepareArea();
        // No failure, which rooms would start all over for
        expect(prepareRun.get()?.failures).toBeUndefined();
        expect(preparedArea.get()?.key).toBe(currentAreaKey.get());
        expect(missingAhead.get()).toBe(currentAreaKey.get());

        await prepareArea();
        expect(missingAhead.get()).toBeNull();
    });

    it("retries only the failed parts", async () => {
        loadAllStations.mockRejectedValueOnce(new Error("offline"));
        preparePlaces.mockResolvedValueOnce({ failed: ["zoo"] });
        await prepareArea();

        const failures = prepareRun.get()!.failures!;
        expect(failures).toMatchObject({ stations: true, places: ["zoo"] });
        expect(preparedArea.get()).toBeNull();

        await prepareArea(failures);
        expect(preparePlaces.mock.calls[1][0]).toEqual(["zoo"]);
        expect(loadAllStations).toHaveBeenCalledTimes(2);
        expect(preparedArea.get()?.key).toBe(currentAreaKey.get());
    });

    it("fails the places when there is no boundary", async () => {
        determineMapBoundaries.mockRejectedValue(new Error("offline"));
        await prepareArea();

        expect(prepareRun.get()?.failures?.boundary).toBe(true);
        expect(prepareRun.get()?.failures?.places).toHaveLength(11);
        expect(preparePlaces).not.toHaveBeenCalled();
    });

    it("can be cancelled", async () => {
        loadAllStations.mockImplementation(async () => cancelPrepare());
        await prepareArea();

        expect(prepareRun.get()?.state).toBe("cancelled");
        expect(preparePlaces).not.toHaveBeenCalled();
        expect(preparedArea.get()).toBeNull();
    });
});
