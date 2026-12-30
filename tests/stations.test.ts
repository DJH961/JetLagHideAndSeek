import { beforeEach, describe, expect, it, vi } from "vitest";

const { findPlacesInZone } = vi.hoisted(() => ({
    findPlacesInZone: vi.fn(),
}));

vi.mock("@/maps/api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/api")>()),
    findPlacesInZone,
}));

import {
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    includeDefaultStations,
    mergeDuplicates,
    useCustomStations,
} from "@/lib/context";
import {
    convertRadius,
    loadAllStations,
    loadStations,
    matchesFilter,
    searchNearbyLocations,
    stationName,
} from "@/maps/stations";

describe("convertRadius", () => {
    it("converts from the user's unit", () => {
        expect(convertRadius(500, "meters", "kilometers")).toBeCloseTo(0.5);
        expect(convertRadius(500, "meters", "miles")).toBeCloseTo(0.3107, 3);
        expect(convertRadius(1, "miles", "kilometers")).toBeCloseTo(1.609, 2);
        expect(convertRadius(2, "kilometers", "kilometers")).toBeCloseTo(2);
    });
});

describe("searchNearbyLocations", () => {
    const base = { unit: "kilometers" as const, margin: 1 };
    const distanceTo = async (x: number) => x;

    it("keeps everything within the margin of the nearest place", async () => {
        const find = vi.fn(async () => [5, 5.5, 8]);
        await expect(
            searchNearbyLocations({ ...base, find, distanceTo }),
        ).resolves.toEqual([5, 5.5]);
        expect(find).toHaveBeenCalledTimes(1);
    });

    it("widens the search until the margin is covered", async () => {
        const find = vi.fn(async (radius: number) =>
            radius < 60 ? (radius < 30.5 ? [29.5] : [29.5, 30.2]) : [],
        );
        await expect(
            searchNearbyLocations({ ...base, find, distanceTo }),
        ).resolves.toEqual([29.5, 30.2]);
        expect(find.mock.calls.map(([r]) => r)).toEqual([30, 30.5]);
    });

    it("gives up when nothing is ever found", async () => {
        const find = vi.fn(async () => [] as number[]);
        await expect(
            searchNearbyLocations({ ...base, find, distanceTo }),
        ).rejects.toThrow("483 kilometers");
        expect(find.mock.calls.length).toBeLessThanOrEqual(10);
    });

    it("stops when aborted", async () => {
        const controller = new AbortController();
        const find = vi.fn(async () => {
            controller.abort();
            return [] as number[];
        });
        await expect(
            searchNearbyLocations({
                ...base,
                find,
                distanceTo,
                signal: controller.signal,
            }),
        ).rejects.toThrow();
        expect(find).toHaveBeenCalledTimes(1);
    });
});

describe("loadStations", () => {
    const node = (id: number) => ({
        type: "node",
        id,
        lat: 49.6,
        lon: 6.13,
        tags: { railway: "station", name: "Luxembourg" },
    });

    beforeEach(() => {
        findPlacesInZone.mockReset();
        findPlacesInZone.mockResolvedValue({ elements: [node(1)] });
        displayHidingZonesOptions.set(["[railway=station]"]);
        useCustomStations.set(false);
        includeDefaultStations.set(false);
        mergeDuplicates.set(false);
        disabledStations.set([]);
        customStations.set([
            { id: "c1", name: "Kirchberg", lat: 49.63, lng: 6.16 },
        ]);
    });

    it("loads the configured types and passes the signal", async () => {
        const { signal } = new AbortController();
        const places = await loadStations(signal);
        expect(places.map((p) => p.properties.id)).toEqual(["node/1"]);
        // First a look for all types in the cache
        expect(findPlacesInZone.mock.calls[0][6]).toMatchObject({
            cachedOnly: true,
        });
    });

    it("downloads only the chosen types when nothing is cached", async () => {
        findPlacesInZone.mockImplementation(async (...args: any[]) =>
            args[6].cachedOnly ? null : { elements: [node(1)] },
        );
        const { signal } = new AbortController();
        await expect(loadStations(signal)).resolves.toHaveLength(1);
        expect(findPlacesInZone).toHaveBeenCalledTimes(2);
        expect(findPlacesInZone.mock.calls[1][0]).toBe("[railway=station]");
        expect(findPlacesInZone.mock.calls[1][4]).toEqual([]);
        expect(findPlacesInZone.mock.calls[1][6]).toEqual({
            signal,
            priority: "core",
        });
    });

    it("filters the cached stations of all types", async () => {
        const at = (id: number, tags: Record<string, string>) => ({
            ...node(id),
            tags,
        });
        findPlacesInZone.mockResolvedValue({
            elements: [
                at(1, { railway: "station" }),
                at(2, { railway: "station", subway: "yes" }),
                at(3, { highway: "bus_stop" }),
                at(4, { railway: "tram_stop" }),
            ],
        });
        displayHidingZonesOptions.set([
            "[railway=station][subway!=yes]",
            "[highway=bus_stop]",
        ]);
        const places = await loadStations();
        expect(places.map((p) => p.properties.id)).toEqual([
            "node/1",
            "node/3",
        ]);
        expect(findPlacesInZone).toHaveBeenCalledTimes(1);
    });

    it("leaves out disabled stations", async () => {
        disabledStations.set(["node/1"]);
        await expect(loadStations()).resolves.toEqual([]);
        await expect(loadAllStations()).resolves.toHaveLength(1);
    });

    it("matches != also when the key is missing", () => {
        const filter = "[railway=station][subway!=yes]";
        expect(matchesFilter({ railway: "station" }, filter)).toBe(true);
        expect(
            matchesFilter({ railway: "station", subway: "yes" }, filter),
        ).toBe(false);
        expect(matchesFilter({ subway: "no" }, filter)).toBe(false);
    });

    it("uses only custom stations without a request", async () => {
        useCustomStations.set(true);
        const places = await loadStations();
        expect(places.map((p) => p.properties.id)).toEqual(["c1"]);
        expect(findPlacesInZone).not.toHaveBeenCalled();
    });

    it("merges custom with default stations", async () => {
        useCustomStations.set(true);
        includeDefaultStations.set(true);
        await expect(loadStations()).resolves.toHaveLength(2);
    });

    it("requires a place type", async () => {
        displayHidingZonesOptions.set([]);
        await expect(loadStations()).rejects.toThrow("place type");
    });
});

describe("stationName", () => {
    it("knows a station whose zone is not on the map, also a disabled one", async () => {
        useCustomStations.set(true);
        includeDefaultStations.set(false);
        customStations.set([
            { id: "n/1", name: "Radolfzell", lat: 47, lng: 9 },
        ]);
        disabledStations.set(["n/1"]);
        await expect(stationName("n/1")).resolves.toBe("Radolfzell");
        await expect(stationName("n/2")).resolves.toBeNull();
    });
});
