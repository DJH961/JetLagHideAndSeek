import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { mapGeoJSON, polyGeoJSON } from "@/lib/context";
import { INITIAL_HIDER } from "@/lib/hider";
import {
    refreshWeather,
    weatherField,
    weatherForecast,
    weatherState,
} from "@/lib/weather";
import { answerChoices } from "@/maps/answers";
import { gridPoints, valueAt } from "@/maps/grid";
import { determineHiderAnswer } from "@/maps/hiderAnswer";
import { questionSchema } from "@/maps/schema";
import {
    compareWeather,
    gridFor,
    METRIC_IDS,
    rounded,
    type WeatherField,
    weatherRegion,
    weatherText,
} from "@/maps/weather";

/** From 0 in the west to 10 in the east. */
const slope: WeatherField = {
    box: [6, 49, 7, 50],
    columns: 3,
    rows: 2,
    values: [0, 5, 10, 0, 5, 10],
    at: 0,
    loadedAt: 0,
};
/** Uneven, with hollows, like a real one. */
const hills: WeatherField = {
    ...slope,
    columns: 6,
    rows: 6,
    values: Array.from(
        { length: 36 },
        (_, i) => 50 + 9 * Math.sin(i * 1.7) + 6 * Math.cos(i * 0.9),
    ),
};
const seekers = { lat: 49.4, lng: 6.45 };

describe("the weather map", () => {
    it("reads between the points and holds on at the edge", () => {
        expect(valueAt(slope, { lat: 49.5, lng: 6.25 })).toBeCloseTo(2.5);
        expect(valueAt(slope, { lat: 49.5, lng: 6.5 })).toBeCloseTo(5);
        expect(valueAt(slope, { lat: 52, lng: 9 })).toBeCloseTo(10);
        expect(valueAt(slope, { lat: 49, lng: 5 })).toBeCloseTo(0);
    });

    it("compares what is shown", () => {
        expect(rounded("temperature", -0.04)).toBe(0);
        expect(Object.is(rounded("humidity", -0.2), 0)).toBe(true);
        expect(weatherText("temperature", 6.44)).toBe("6.4 °C");
        expect(weatherText("temperature", 10, true)).toBe("50.0 °F");
        expect(weatherText("humidity", 80.4)).toBe("80 %");
        const at = (lng: number) => ({ lat: 49.5, lng });
        expect(compareWeather("humidity", slope, at(6.52), at(6.5))).toBe(
            "equal",
        );
        expect(compareWeather("humidity", slope, at(6.9), at(6.5))).toBe(
            "higher",
        );
        expect(compareWeather("humidity", slope, at(6.1), at(6.5))).toBe(
            "lower",
        );
    });

    it("never rules out where the answer would have been right", () => {
        for (const field of [slope, hills]) {
            for (const metric of METRIC_IDS) {
                const region = (higher: boolean) =>
                    weatherRegion(metric, field, seekers, higher)!;
                const [higher, lower] = [region(true), region(false)];
                for (let i = 1; i < 60; i++) {
                    for (let j = 1; j < 60; j++) {
                        const spot = { lng: 6 + i / 60, lat: 49 + j / 60 };
                        const point = [spot.lng, spot.lat];
                        const kept = (region: any) =>
                            turf.booleanPointInPolygon(point, region);
                        const answer = compareWeather(
                            metric,
                            field,
                            spot,
                            seekers,
                        );
                        if (answer !== "lower") expect(kept(higher)).toBe(true);
                        if (answer !== "higher") expect(kept(lower)).toBe(true);
                        const value = valueAt(field, spot);
                        const gap = value - valueAt(field, seekers);
                        if (gap > 3) expect(kept(lower)).toBe(false);
                        if (gap < -3) expect(kept(higher)).toBe(false);
                    }
                }
            }
        }
    });

    it("keeps places with the same value for both answers", () => {
        for (const higher of [true, false]) {
            const region = weatherRegion(
                "humidity",
                slope,
                { lat: 49.4, lng: 6.5 },
                higher,
            )!;
            for (const lng of [6.46, 6.5, 6.54]) {
                expect(turf.booleanPointInPolygon([lng, 49.5], region)).toBe(
                    true,
                );
            }
        }
    });

    it("keeps everything when it is the same everywhere", () => {
        const flat = { ...slope, values: Array(6).fill(3) };
        for (const higher of [true, false]) {
            const region = weatherRegion("rain", flat, seekers, higher)!;
            expect(turf.booleanPointInPolygon([6.9, 49.9], region)).toBe(true);
            expect(turf.booleanPointInPolygon([6.1, 49.1], region)).toBe(true);
        }
    });

    it("stays within what the free service allows", () => {
        const areas: [number, number, number, number][] = [
            [5.7, 49.4, 6.5, 50.2],
            [8.8, 47.4, 9.9, 47.9],
            [6.6, 36.6, 18.5, 47.1],
            [6.1, 49.58, 6.16, 49.63],
        ];
        for (const area of areas) {
            const grid = gridFor(area);
            const count = grid.columns * grid.rows;
            expect(gridPoints(grid)).toHaveLength(count);
            expect(count).toBeGreaterThanOrEqual(4);
            // Weather and air: with 600 a minute, four phones at once
            expect(count * 2).toBeLessThanOrEqual(170);
        }
    });
});

const ask = (data: object = {}) =>
    questionSchema.parse({
        id: "weather",
        key: 1,
        data: { ...seekers, metric: "humidity", field: slope, ...data },
    });

describe("answering", () => {
    const at = (lng: number) => ({
        ...INITIAL_HIDER,
        enabled: true,
        station: { id: "node/1", name: "Alpha", lat: 49.5, lng },
    });
    const answer = (lng: number, data?: object) =>
        determineHiderAnswer(ask(data) as any, at(lng), 0.5, "kilometers");

    it("offers higher and lower", async () => {
        expect(
            (await answerChoices(ask(), null as any)).map((x) => x.id),
        ).toEqual(["higher", "lower"]);
    });

    it("works out the answer from the map of the question", async () => {
        expect(await answer(6.9)).toMatchObject({ answerId: "higher" });
        expect(await answer(6.1)).toMatchObject({ answerId: "lower" });
    });

    it("leaves the choice to the hiders when it is equal", async () => {
        const result = JSON.stringify(await answer(6.45));
        expect(result).toContain("either answer");
        expect(result).not.toContain('answerId":"higher');
    });
});

describe("the download", () => {
    const calls: string[] = [];
    let fail = false;
    const hours = Array.from({ length: 48 }, (_, i) => i * 3600);
    const now = 10.5 * 3_600_000;

    beforeEach(() => {
        vi.useFakeTimers({ now: now });
        calls.length = 0;
        fail = false;
        weatherForecast.set(null);
        polyGeoJSON.set(null);
        mapGeoJSON.set(
            turf.featureCollection([
                turf.bboxPolygon([5.7, 49.4, 6.5, 50.2]),
            ]) as any,
        );
        vi.stubGlobal("fetch", async (url: string) => {
            calls.push(url);
            if (fail) return new Response("", { status: 429 });
            const count = new URL(url).searchParams
                .get("latitude")!
                .split(",").length;
            const row = (value: (h: number) => number | null) =>
                hours.map((_, h) => value(h));
            return Response.json(
                Array.from({ length: count }, (_, p) => ({
                    hourly: {
                        time: hours,
                        temperature_2m: row((h) => h + p),
                        relative_humidity_2m: row(() => 80),
                        wind_speed_10m: row(() => 5),
                        us_aqi: row((h) => (h === 10 ? null : 30)),
                    },
                    daily: {
                        time: [0, 86400],
                        precipitation_probability_max: [20, 70],
                    },
                })),
            );
        });
    });

    it("asks once and takes the values between two hours", async () => {
        await Promise.all([refreshWeather(), refreshWeather()]);
        expect(calls).toHaveLength(2);
        const field = weatherField("temperature")!;
        expect(field.values.slice(0, 3)).toEqual([10.5, 11.5, 12.5]);
        expect(weatherField("rain")!.values[0]).toBe(20);
        expect(weatherField("rain", 90_000_000)!.values[0]).toBe(70);
        // A gap in the numbers is no number
        expect(weatherField("air")).toBeNull();
        await refreshWeather({ now: true });
        expect(calls).toHaveLength(2);
    });

    it("sends the area only, one height entry per point", async () => {
        vi.setSystemTime(now + 2 * 3_600_000);
        await refreshWeather();
        const [weather] = calls.map((x) => new URL(x));
        const { searchParams } = weather;
        const lat = searchParams.get("latitude")!.split(",");
        expect(searchParams.get("elevation")!.split(",")).toHaveLength(
            lat.length,
        );
        expect(Math.min(...lat.map(Number))).toBeCloseTo(49.373, 2);
    });

    it("does not go on asking after a failure", async () => {
        vi.setSystemTime(now + 4 * 3_600_000);
        fail = true;
        await refreshWeather();
        expect(weatherState.get()).toBe("failed");
        await refreshWeather();
        expect(calls).toHaveLength(2);
        expect(weatherField("wind")).toBeNull();
        vi.setSystemTime(now + 4 * 3_600_000 + 6000);
        fail = false;
        await refreshWeather({ now: true });
        expect(weatherField("wind")!.values[0]).toBe(5);
    });

    it("does not use the weather of another area or an old one", async () => {
        vi.setSystemTime(now + 6 * 3_600_000);
        await refreshWeather();
        expect(weatherField("wind")).not.toBeNull();
        mapGeoJSON.set(
            turf.featureCollection([turf.bboxPolygon([8, 47, 9, 48])]) as any,
        );
        expect(weatherField("wind")).toBeNull();
    });
});
