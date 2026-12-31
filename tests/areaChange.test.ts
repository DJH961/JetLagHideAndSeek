import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { determineMapBoundaries, loadAllStations } = vi.hoisted(() => ({
    determineMapBoundaries: vi.fn(),
    loadAllStations: vi.fn(async () => [] as unknown[]),
}));
vi.mock("@/maps/stations", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/stations")>()),
    loadAllStations,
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
    chosenArea,
    dropAreaChange,
    retryAreaChange,
} from "@/lib/areaChange";
import { findReady, packById, readyArea } from "@/lib/areas";
import {
    additionalMapGeoLocations,
    addQuestion,
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    mapGeoJSON,
    mapGeoLocation,
    polyGeoJSON,
    questions,
    trainStopsFromBefore,
    useCustomStations,
} from "@/lib/context";
import type { GameArea } from "@/lib/share/mapState";
import { TRAIN_STATIONS, WITH_SMALL_STOPS } from "@/lib/trainStops";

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
    disabledStations.set([]);
    additionalMapGeoLocations.set([]);
    questions.set([]);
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

describe("the line about the chosen area", () => {
    const choose = (name: string, id: number, lng = 2) => {
        determineMapBoundaries.mockResolvedValueOnce(box(lng, 48));
        return changeArea(place(name, id));
    };

    it("loads the stations by itself and says so", async () => {
        await choose("Kiel", 30);
        expect(chosenArea.get()!.stations).toBe("loading");
        await vi.waitFor(
            () => expect(chosenArea.get()!.stations).toBe("loaded"),
            2000,
        );
        loadAllStations.mockRejectedValueOnce(new Error("offline"));
        await choose("Bonn", 31);
        await vi.waitFor(
            () => expect(chosenArea.get()!.stations).toBe("failed"),
            2000,
        );
    });

    it("offers to preload once for each area", async () => {
        await choose("Lyon", 20);
        expect(chosenArea.get()).toMatchObject({ name: "Lyon", suggest: true });
        // Nothing hung on the old one
        expect(chosenArea.get()!.undo).toBeNull();
        await choose("Bern", 21);
        await choose("Lyon", 20);
        expect(chosenArea.get()!.suggest).toBe(false);
    });

    it("goes when somebody else changes the area", async () => {
        await choose("Oslo", 22);
        mapGeoLocation.set(place("Rome", 4).location!);
        expect(chosenArea.get()).toBeNull();
    });

    it("brings back area, stations and questions", async () => {
        const more = [
            { added: true, base: false, location: place("Next", 9).location! },
        ];
        additionalMapGeoLocations.set(more);
        disabledStations.set(["node/1"]);
        addQuestion({ id: "radius", data: { lat: 49, lng: 6 } } as any);
        const asked = structuredClone(questions.get());
        await choose("Graz", 23);
        expect(questions.get()).toEqual([]);
        disabledStations.set([]);
        const switches = areaSwitches.get();
        chosenArea.get()!.undo!();
        expect(mapGeoLocation.get().properties.name).toBe("Oldtown");
        expect(additionalMapGeoLocations.get()).toEqual(more);
        expect(mapGeoJSON.get()).toEqual(OLD);
        expect(disabledStations.get()).toEqual(["node/1"]);
        expect(questions.get()).toEqual(asked);
        expect(chosenArea.get()).toBeNull();
        expect(areaSwitches.get()).toBe(switches + 1);
    });

    it("never undoes over a question asked since", async () => {
        disabledStations.set(["node/1"]);
        await choose("Metz", 24);
        const { undo } = chosenArea.get()!;
        addQuestion({ id: "radius", data: { lat: 48, lng: 2 } } as any);
        undo!();
        expect(mapGeoLocation.get().properties.name).toBe("Metz");
        expect(questions.get()).toHaveLength(1);
    });

    it("counts small train stops from the next area on", async () => {
        displayHidingZonesOptions.set(TRAIN_STATIONS);
        await choose("Ulm", 25);
        // Chosen by somebody
        expect(displayHidingZonesOptions.get()).toEqual(TRAIN_STATIONS);
        trainStopsFromBefore.set(true);
        disabledStations.set(["node/1"]);
        await choose("Nice", 26);
        expect(displayHidingZonesOptions.get()).toEqual(WITH_SMALL_STOPS);
        expect(trainStopsFromBefore.get()).toBe(false);
        chosenArea.get()!.undo!();
        expect(displayHidingZonesOptions.get()).toEqual(TRAIN_STATIONS);
        expect(trainStopsFromBefore.get()).toBe(true);
    });
});

it("finds a ready-made area by any of its names", () => {
    const names = (x: string) => findReady(x).map((pack) => pack.id);
    for (const x of ["Lake Con", "bodensee", "BODEN", "Constance", "lac de"])
        expect([x, names(x)]).toEqual([x, ["lake-constance"]]);
    for (const x of ["", "la", "Paris", "Luxembourg"])
        expect([x, names(x)]).toEqual([x, []]);
});
