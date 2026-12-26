import { beforeEach, describe, expect, it, vi } from "vitest";

const { determineMapBoundaries, preparePlaces, loadStations } = vi.hoisted(
    () => ({
        determineMapBoundaries: vi.fn(),
        preparePlaces: vi.fn(),
        loadStations: vi.fn(),
    }),
);

vi.mock("@/maps/api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/api")>()),
    determineMapBoundaries,
    preparePlaces,
}));
vi.mock("@/maps/stations", () => ({ loadStations }));

import { displayHidingZonesOptions } from "@/lib/context";
import {
    cancelPrepare,
    currentAreaKey,
    expandBbox,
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
    loadStations.mockReset().mockResolvedValue([]);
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
        expect(loadStations).toHaveBeenCalled();
        expect(preparedArea.get()?.key).toBe(currentAreaKey.get());
        expect(prepareRun.get()?.failures).toBeUndefined();

        displayHidingZonesOptions.set(["[railway=tram_stop]"]);
        expect(preparedArea.get()?.key).not.toBe(currentAreaKey.get());
    });

    it("retries only the failed parts", async () => {
        loadStations.mockRejectedValueOnce(new Error("offline"));
        preparePlaces.mockResolvedValueOnce({ failed: ["zoo"] });
        await prepareArea();

        const failures = prepareRun.get()!.failures!;
        expect(failures).toMatchObject({ stations: true, places: ["zoo"] });
        expect(preparedArea.get()).toBeNull();

        await prepareArea(failures);
        expect(preparePlaces.mock.calls[1][0]).toEqual(["zoo"]);
        expect(loadStations).toHaveBeenCalledTimes(2);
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
        loadStations.mockImplementation(async () => cancelPrepare());
        await prepareArea();

        expect(prepareRun.get()?.state).toBe("cancelled");
        expect(preparePlaces).not.toHaveBeenCalled();
        expect(preparedArea.get()).toBeNull();
    });
});
