/**
 * The weather over the game area, from Open-Meteo: free, without a key. One
 * download has every hour of today and tomorrow for all five questions, so
 * that a phone needs few of them and can go on without a connection. Only the
 * grid over the whole area is ever sent, never where somebody is.
 */
import { persistentAtom } from "@nanostores/persistent";
import * as turf from "@turf/turf";
import { atom } from "nanostores";

import { mapGeoJSON, polyGeoJSON } from "@/lib/context";
import { gridPoints } from "@/maps/grid";
import {
    gridFor,
    isWhole,
    type Metric,
    type WeatherField,
} from "@/maps/weather";

const HOUR = 3_600_000;
/** Newer ones are asked for after so long, and older ones never used. */
const FRESH_MS = HOUR;
const OLDEST_MS = 12 * HOUR;
/** The service counts by the minute, so a failure waits for so long. */
const RETRY_MS = 60_000;
const TIMEOUT_MS = 20_000;

interface Forecast extends Pick<WeatherField, "box" | "columns" | "rows"> {
    loadedAt: number;
    /** Of the first hour, and of each day. */
    from: number;
    days: number[];
    /** By hour (rain: by day), then by point. */
    values: Partial<Record<Metric, (number | null)[][]>>;
}

const forecast = persistentAtom<Forecast | null>("weatherForecast", null, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

export const weatherState = atom<"idle" | "loading" | "failed">("idle");

const area = () => {
    const found = polyGeoJSON.get() ?? mapGeoJSON.get();
    if (!found?.features.length) return null;
    const [west, south, east, north] = turf.bbox(found);
    return gridFor([west, south, east, north]);
};

const isFor = (f: Forecast | null, grid: ReturnType<typeof area>) =>
    !!f && !!grid && f.box.join() === grid.box.join();

const urls = (grid: NonNullable<ReturnType<typeof area>>) => {
    const points = gridPoints(grid);
    const where = `latitude=${points.map((p) => p.lat.toFixed(3))}&longitude=${points.map((p) => p.lng.toFixed(3))}&timeformat=unixtime&timezone=auto&forecast_days=2`;
    // No correction for the height of each point: hills between the points of
    // the grid would make it jump
    const flat = `&elevation=${points.map(() => "nan")}`;
    return [
        `https://api.open-meteo.com/v1/forecast?${where}${flat}&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m&daily=precipitation_probability_max`,
        `https://air-quality-api.open-meteo.com/v1/air-quality?${where}&hourly=us_aqi`,
    ];
};

const load = async (url: string): Promise<any[]> => {
    const response = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Weather: ${response.status}`);
    const all = await response.json();
    return Array.isArray(all) ? all : [all];
};

/** From one list of times per point to one list of points per time. */
const byTime = (all: any[], part: string, name: string) =>
    (all[0][part].time as number[]).map((_, i) =>
        all.map((point) => point[part][name][i] as number | null),
    );

let triedAt = 0;
let running: Promise<void> | null = null;

const download = async (grid: NonNullable<ReturnType<typeof area>>) => {
    weatherState.set("loading");
    try {
        const [weather, air] = await Promise.allSettled(urls(grid).map(load));
        if (weather.status === "rejected") throw weather.reason;
        const all = weather.value;
        const from = all[0].hourly.time[0] * 1000;
        forecast.set({
            ...grid,
            loadedAt: Date.now(),
            from,
            days: all[0].daily.time.map((t: number) => t * 1000),
            values: {
                temperature: byTime(all, "hourly", "temperature_2m"),
                humidity: byTime(all, "hourly", "relative_humidity_2m"),
                wind: byTime(all, "hourly", "wind_speed_10m"),
                rain: byTime(all, "daily", "precipitation_probability_max"),
                // It has a server of its own, and four questions do without
                ...(air.status === "fulfilled" &&
                    air.value[0].hourly.time[0] * 1000 === from && {
                        air: byTime(air.value, "hourly", "us_aqi"),
                    }),
            },
        });
        weatherState.set("idle");
    } catch (error) {
        console.warn("No weather", error);
        weatherState.set("failed");
    }
};

/** Loads the weather unless this phone has it; `now`: somebody asked for it. */
export const refreshWeather = ({ now = false } = {}): Promise<void> => {
    if (running) return running;
    const grid = area();
    if (!grid) return Promise.resolve();
    const have = forecast.get();
    const fresh =
        isFor(have, grid) &&
        Date.now() - have!.loadedAt < FRESH_MS &&
        !!have!.values.air;
    const wait = Date.now() - triedAt < (now ? 5000 : RETRY_MS);
    if (fresh || wait) return Promise.resolve();
    triedAt = Date.now();
    running = download(grid).finally(() => (running = null));
    return running;
};

/** The weather map for a question asked at `at`; null while there is none. */
export const weatherField = (
    metric: Metric,
    at = Date.now(),
): WeatherField | null => {
    const have = forecast.get();
    const rows = have?.values[metric];
    if (!have || !rows || !isFor(have, area())) return null;
    if (Date.now() - have.loadedAt > OLDEST_MS) return null;
    let values: (number | null)[];
    if (metric === "rain") {
        const day = have.days.findLastIndex((start) => start <= at);
        values = rows[day] ?? [];
    } else {
        // Between two full hours, as the weather does not jump either
        const hours = (at - have.from) / HOUR;
        const low = Math.floor(hours);
        const [a, b] = [rows[low], rows[low + 1]];
        if (!a) return null;
        values = a.map((x, i) => {
            const y = b?.[i] ?? x;
            return x === null || y === null
                ? null
                : x + (y - x) * (hours - low);
        });
    }
    const { box, columns, rows: count, loadedAt } = have;
    const field = {
        box,
        columns,
        rows: count,
        values: values.map((x) =>
            // The others get no more than what is compared, and a little
            x === null ? NaN : Number(x.toFixed(2)),
        ),
        at: Math.round(at),
        loadedAt,
    };
    return isWhole(field) ? field : null;
};

export { forecast as weatherForecast };
