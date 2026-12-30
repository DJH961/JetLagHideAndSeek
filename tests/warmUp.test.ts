import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    metro: vi.fn(),
    waters: vi.fn(),
    heights: vi.fn(),
    land: vi.fn(),
    operators: vi.fn(),
}));
vi.mock("@/maps/metro", () => ({ prepareMetro: mocks.metro }));
vi.mock("@/maps/questions/measuring", () => ({ prepareWaters: mocks.waters }));
vi.mock("@/maps/heights", () => ({ heightAt: mocks.heights }));
vi.mock("@/maps/landmass", () => ({ landmassName: mocks.land }));
vi.mock("@/maps/geo-utils/operators", async (original) => ({
    ...(await original<typeof import("@/maps/geo-utils/operators")>()),
    loadOperators: mocks.operators,
}));

import * as turf from "@turf/turf";

import { polyGeoJSON } from "@/lib/context";
import { currentAreaKey, missingAhead, preparedArea } from "@/lib/prepareArea";
import { loadAhead, startWarmUp } from "@/lib/warmUp";

const area = (east: number) =>
    turf.featureCollection([turf.bboxPolygon([6, 49.5, east, 49.7])]) as any;
const online = new EventTarget();
let stop = () => {};
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const prepared = () =>
    preparedArea.set({ key: currentAreaKey.get(), at: Date.now() });

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", online);
    vi.stubGlobal("navigator", { onLine: true });
    Object.values(mocks).forEach((x) => x.mockReset().mockResolvedValue(null));
    missingAhead.set(null);
    preparedArea.set(null);
    polyGeoJSON.set(area(6.2));
});
afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it("says whether all of it came, and goes on after a failure", async () => {
    expect(await loadAhead([6, 49.5, 6.2, 49.7])).toBe(true);
    mocks.metro.mockRejectedValueOnce(new Error("offline"));
    expect(await loadAhead([6, 49.5, 6.2, 49.7])).toBe(false);
    expect(mocks.land).toHaveBeenCalledTimes(2);
    expect(mocks.operators).toHaveBeenCalledTimes(2);
});

it("loads once for a prepared area only", async () => {
    stop = startWarmUp();
    await wait(20_000);
    expect(mocks.waters).not.toHaveBeenCalled();
    prepared();
    await wait(20_000);
    online.dispatchEvent(new Event("online"));
    await wait(600_000);
    expect(mocks.waters).toHaveBeenCalledTimes(1);
});

it("tries again after a failure, a few times, and says so meanwhile", async () => {
    mocks.waters.mockRejectedValue(new Error("offline"));
    prepared();
    stop = startWarmUp();
    await wait(9000);
    expect(missingAhead.get()).toBe(currentAreaKey.get());
    await wait(600_000);
    expect(mocks.waters).toHaveBeenCalledTimes(4);

    // Back online it starts anew
    mocks.waters.mockResolvedValue(null);
    online.dispatchEvent(new Event("online"));
    await wait(9000);
    expect(mocks.waters).toHaveBeenCalledTimes(5);
    expect(missingAhead.get()).toBeNull();
    await wait(600_000);
    expect(mocks.waters).toHaveBeenCalledTimes(5);
});

it("never runs twice at once, and leaves an area which was changed", async () => {
    let signal: AbortSignal | undefined;
    mocks.waters.mockImplementationOnce((options) => {
        signal = options.signal;
        return new Promise((_, reject) =>
            signal!.addEventListener("abort", () => reject(signal!.reason)),
        );
    });
    prepared();
    stop = startWarmUp();
    await wait(9000);
    online.dispatchEvent(new Event("online"));
    await wait(60_000);
    expect(mocks.waters).toHaveBeenCalledTimes(1);

    polyGeoJSON.set(area(6.4));
    expect(signal!.aborted).toBe(true);
    prepared();
    await wait(9000);
    expect(mocks.waters).toHaveBeenCalledTimes(2);
    expect(missingAhead.get()).toBeNull();
});
