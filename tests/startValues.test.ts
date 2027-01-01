import * as turf from "@turf/turf";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { determineMapBoundaries, loadStations } = vi.hoisted(() => ({
    determineMapBoundaries: vi.fn(),
    loadStations: vi.fn(async () => [] as unknown[]),
}));
vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return { persistentAtom: (_: string, initial: unknown) => atom(initial) };
});
vi.mock("@/maps/stations", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/stations")>()),
    loadStations,
    loadAllStations: loadStations,
}));
vi.mock("@/maps/api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/api")>()),
    determineMapBoundaries,
}));

import { applyEdition } from "@/lib/applyEdition";
import { changeArea, chosenArea } from "@/lib/areaChange";
import { packById, readyArea } from "@/lib/areas";
import {
    displayHidingZonesOptions,
    hidingRadius,
    hidingRadiusUnits,
    mapGeoLocation,
    polyGeoJSON,
} from "@/lib/context";
import { gameSize } from "@/lib/edition";
import { hidingMinutesOf, writePlan } from "@/lib/game/flow";
import { houseRules, roundPlan, sizeNow } from "@/lib/game/ledger";
import { answerMinutes } from "@/lib/game/rules";
import {
    chooseSize,
    followStartValues,
    isAsSuggested,
    suggestStart,
} from "@/lib/startValues";

/** About this many km², near the equator. */
const square = (km2: number) => {
    const side = Math.sqrt(km2) / 111.195;
    return turf.featureCollection([turf.bboxPolygon([10, 0, 10 + side, side])]);
};
const choose = (name: string, osm_id: number, km2: number) => {
    determineMapBoundaries.mockResolvedValueOnce(square(km2));
    return changeArea({
        location: {
            ...structuredClone(mapGeoLocation.get()),
            properties: { ...mapGeoLocation.get().properties, name, osm_id },
        },
        additionalLocations: [],
        polygon: null,
    });
};
const chooseLake = () =>
    changeArea({
        location: null,
        additionalLocations: [],
        polygon: readyArea(packById("lake-constance")!) as any,
    } as any);
const now = () => [
    gameSize.get(),
    `${hidingRadius.get()} ${hidingRadiusUnits.get()}`,
    hidingMinutesOf(roundPlan.get(), gameSize.get()),
];
const stations = (count: number) =>
    loadStations.mockImplementation(async () =>
        Array.from({ length: count }, () => ({})),
    );
const settle = () => vi.advanceTimersByTimeAsync(3000);

let stop = () => {};
beforeEach(() => {
    vi.useFakeTimers();
    polyGeoJSON.set(null);
    applyEdition("metric");
    writePlan({ minutes: 0 });
    stations(0);
    stop = followStartValues();
});
afterEach(() => {
    stop();
    vi.useRealTimers();
});

describe("what fits an area", () => {
    it.each([
        // The examples of the rulebook
        ["Lower Manhattan", 10, 40, "small"],
        ["Winston-Salem", 345, 0, "small"],
        ["New York City", 780, 490, "medium"],
        ["Hong Kong", 1110, 170, "medium"],
        ["Greater London", 1572, 600, "medium"],
        ["Switzerland", 41285, 1700, "large"],
        ["Japan", 377975, 9000, "large"],
        // In between, the stations decide
        ["Munich", 310, 130, "medium"],
        ["a town of that size", 310, 12, "small"],
        ["a busy region", 5000, 400, "large"],
        ["a quiet region", 5000, 40, "medium"],
    ])("%s", (_name, km2, count, size) => {
        expect(suggestStart(km2, count).size).toBe(size);
    });

    it("has half the zone in a small area full of stations", () => {
        expect(suggestStart(105, 300).dense).toBe(true);
        expect(suggestStart(310, 1200).dense).toBe(true);
        expect(suggestStart(310, 130).dense).toBe(false);
        // Not small
        expect(suggestStart(891, 7000).dense).toBe(false);
        expect(suggestStart(105, null).dense).toBe(false);
    });
});

describe("choosing an area", () => {
    it("sets size, radius and hiding time by itself", async () => {
        await choose("Region", 11, 20000);
        expect(now()).toEqual(["large", "1 kilometers", 180]);
        await choose("Town", 12, 60);
        expect(now()).toEqual(["small", "500 meters", 30]);
        await choose("City", 13, 900);
        expect(now()).toEqual(["medium", "500 meters", 60]);
        expect(isAsSuggested()).toBe(true);
    });

    it("starts at Lake Constance with a large game of two hours", async () => {
        await chooseLake();
        expect(now()).toEqual(["large", "1 kilometers", 120]);
        await settle();
        expect(now()).toEqual(["large", "1 kilometers", 120]);
        // Its hours go with its size
        chooseSize("medium");
        expect(now()).toEqual(["medium", "500 meters", 60]);
        chooseSize("large");
        expect(now()).toEqual(["large", "1 kilometers", 120]);
        // But not typed ones
        writePlan({ minutes: 90 });
        chooseSize("medium");
        expect(now()).toEqual(["medium", "500 meters", 90]);
        // Elsewhere as in the rulebook again
        await choose("City", 13, 900);
        expect(now()).toEqual(["medium", "500 meters", 60]);
    });

    it("counts the stations, and again when others are chosen", async () => {
        stations(300);
        await choose("Paris", 14, 105);
        expect(now()).toEqual(["small", "500 meters", 30]);
        await settle();
        expect(now()).toEqual(["small", "250 meters", 30]);
        stations(20);
        displayHidingZonesOptions.set(["[railway=station]"]);
        await settle();
        expect(now()).toEqual(["small", "500 meters", 30]);
        stations(120);
        await choose("Munich", 15, 310);
        await settle();
        expect(now()).toEqual(["medium", "500 meters", 60]);
    });

    it("keeps what somebody changed, until the next area", async () => {
        stations(300);
        await choose("Paris", 14, 105);
        hidingRadius.set(400);
        await settle();
        expect(now()).toEqual(["small", "400 meters", 30]);
        displayHidingZonesOptions.set(["[railway=tram_stop]"]);
        await settle();
        expect(now()).toEqual(["small", "400 meters", 30]);
        expect(isAsSuggested()).toBe(false);
        await choose("Region", 11, 20000);
        expect(now()).toEqual(["large", "1 kilometers", 180]);
    });

    it("gives the time for photos which goes with the size", async () => {
        const photo = () =>
            answerMinutes("photo", sizeNow.get(), houseRules.get());
        await chooseLake();
        expect(photo()).toBe(20);
        await choose("Town", 12, 60);
        expect(photo()).toBe(10);
        await choose("Region", 11, 20000);
        expect(photo()).toBe(20);
    });

    it("does not count a change made while the stations load", async () => {
        let done: (x: unknown[]) => void = () => {};
        loadStations.mockImplementation(
            () => new Promise((resolve) => (done = resolve)),
        );
        await choose("Paris", 14, 105);
        await settle();
        writePlan({ minutes: 45 });
        done(Array(300).fill({}));
        await settle();
        expect(now()).toEqual(["small", "500 meters", 45]);
    });

    it("follows the edition", async () => {
        stations(300);
        await choose("Paris", 14, 105);
        await settle();
        applyEdition("imperial");
        await settle();
        expect(now()).toEqual(["small", "0.125 miles", 30]);
        applyEdition("metric");
        await settle();
        expect(now()).toEqual(["small", "250 meters", 30]);
    });

    it("comes back with Undo", async () => {
        await choose("City", 13, 900);
        hidingRadius.set(300);
        writePlan({ minutes: 50 });
        await chooseLake();
        expect(now()).toEqual(["large", "1 kilometers", 120]);
        polyGeoJSON.set(polyGeoJSON.get());
        const { undo } = chosenArea.get()!;
        // Nothing to take back from one place without questions
        if (undo) {
            undo();
            expect(now()).toEqual(["medium", "300 meters", 50]);
        }
        await chooseLake();
        await choose("Town", 12, 60);
        expect(now()).toEqual(["small", "500 meters", 30]);
        chosenArea.get()!.undo!();
        expect(now()).toEqual(["large", "1 kilometers", 120]);
        expect(isAsSuggested()).toBe(true);
    });
});
