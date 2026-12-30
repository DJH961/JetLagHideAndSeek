import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { determineMapBoundaries } = vi.hoisted(() => ({
    determineMapBoundaries: vi.fn(),
}));
vi.mock("@/maps/api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/api")>()),
    determineMapBoundaries,
}));

import {
    areaChange,
    areaSwitches,
    areaTitle,
    changeArea,
    dropAreaChange,
    retryAreaChange,
} from "@/lib/areaChange";
import { findReady, packById, readyArea } from "@/lib/areas";
import {
    customStations,
    mapGeoJSON,
    mapGeoLocation,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import type { GameArea } from "@/lib/share/mapState";

const place = (name: string, osm_id: number): GameArea => ({
    location: {
        ...structuredClone(mapGeoLocation.get()),
        properties: { ...mapGeoLocation.get().properties, name, osm_id },
    },
    additionalLocations: [],
    polygon: null,
});
const box = (lng: number, lat: number) =>
    turf.featureCollection([
        turf.bboxPolygon([lng, lat, lng + 0.1, lat + 0.1]),
    ]);
const OLD = box(6, 49);

beforeEach(() => {
    dropAreaChange();
    determineMapBoundaries.mockReset();
    polyGeoJSON.set(null);
    mapGeoLocation.set(place("Oldtown", 1).location!);
    mapGeoJSON.set(OLD as any);
    useCustomStations.set(false);
    customStations.set([]);
});

describe("choosing another area", () => {
    it("keeps the old one until the new one is here, then changes all", async () => {
        let done: (value: unknown) => void = () => {};
        determineMapBoundaries.mockReturnValue(
            new Promise((resolve) => (done = resolve)),
        );
        const switches = areaSwitches.get();
        const change = changeArea(place("Paris", 2));
        expect(areaChange.get()).toMatchObject({
            name: "Paris",
            state: "loading",
        });
        expect(mapGeoLocation.get().properties.name).toBe("Oldtown");
        expect(mapGeoJSON.get()).toEqual(OLD);

        const seen: unknown[] = [];
        const stop = mapGeoJSON.listen((x) => seen.push(x));
        done(box(2, 48));
        await change;
        stop();
        expect(mapGeoLocation.get().properties.name).toBe("Paris");
        // Never without a border in between
        expect(seen).toEqual([box(2, 48)]);
        expect(areaChange.get()).toBeNull();
        expect(areaSwitches.get()).toBe(switches + 1);
    });

    it("leaves everything as it was when it fails, and can try again", async () => {
        determineMapBoundaries.mockRejectedValueOnce(new Error("offline"));
        await changeArea(place("Paris", 2));
        expect(areaChange.get()?.state).toBe("failed");
        expect(mapGeoLocation.get().properties.name).toBe("Oldtown");
        expect(mapGeoJSON.get()).toEqual(OLD);

        determineMapBoundaries.mockResolvedValueOnce(box(2, 48));
        retryAreaChange();
        await vi.waitFor(() => expect(areaChange.get()).toBeNull());
        expect(mapGeoLocation.get().properties.name).toBe("Paris");
    });

    it("goes to the last one when two are chosen quickly", async () => {
        let first: (value: unknown) => void = () => {};
        determineMapBoundaries
            .mockReturnValueOnce(new Promise((resolve) => (first = resolve)))
            .mockResolvedValueOnce(box(9, 47));
        const slow = changeArea(place("Paris", 2));
        await changeArea(place("Vaduz", 3));
        first(box(2, 48));
        await slow;
        expect(mapGeoLocation.get().properties.name).toBe("Vaduz");
        expect(mapGeoJSON.get()).toEqual(box(9, 47));
    });

    it("yields to an area which came from somebody else", async () => {
        determineMapBoundaries.mockImplementation(async () => {
            mapGeoLocation.set(place("Rome", 4).location!);
            return box(2, 48);
        });
        await changeArea(place("Paris", 2));
        expect(mapGeoLocation.get().properties.name).toBe("Rome");
        expect(areaChange.get()).toBeNull();
    });

    it("switches off a station list of another place, but keeps it", async () => {
        const list = [{ id: "a", name: "A", lat: 49.05, lng: 6.05 }];
        customStations.set(list);
        useCustomStations.set(true);
        determineMapBoundaries.mockResolvedValue(box(6, 49));
        await changeArea(place("Nearby", 5));
        expect(useCustomStations.get()).toBe(true);
        determineMapBoundaries.mockResolvedValue(box(2, 48));
        await changeArea(place("Paris", 2));
        expect(useCustomStations.get()).toBe(false);
        expect(customStations.get()).toEqual(list);
    });

    it("needs no map server for a ready-made area", async () => {
        const polygon = readyArea(packById("lake-constance")!);
        await changeArea({ ...place("Oldtown", 1), polygon });
        expect(determineMapBoundaries).not.toHaveBeenCalled();
        expect(mapGeoJSON.get()).toEqual(polygon);
        expect(useCustomStations.get()).toBe(true);
        expect(areaTitle({ ...place("x", 1), polygon })).toBe("Lake Constance");
    });
});

it("finds a ready-made area by any of its names", () => {
    const names = (x: string) => findReady(x).map((pack) => pack.id);
    for (const x of ["Lake Con", "bodensee", "BODEN", "Constance", "lac de"])
        expect([x, names(x)]).toEqual([x, ["lake-constance"]]);
    for (const x of ["", "la", "Paris", "Luxembourg"])
        expect([x, names(x)]).toEqual([x, []]);
});
