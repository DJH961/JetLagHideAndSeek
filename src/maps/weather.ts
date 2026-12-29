/**
 * Weather questions of expert mode: is it higher or lower at the hiders' place
 * than at the seekers'? The question carries the weather map it was asked with,
 * so that both sides compare the same numbers, also without a connection.
 */
import * as turf from "@turf/turf";
import type { Feature, MultiPolygon, Polygon } from "geojson";

export const METRIC_IDS = [
    "temperature",
    "humidity",
    "wind",
    "rain",
    "air",
] as const;
export type Metric = (typeof METRIC_IDS)[number];

export const METRICS: Record<
    Metric,
    { name: string; unit: string; step: number; about?: string }
> = {
    temperature: { name: "Temperature", unit: "°C", step: 0.1 },
    humidity: { name: "Humidity", unit: "%", step: 1 },
    wind: { name: "Wind speed", unit: "km/h", step: 1 },
    rain: {
        name: "Chance of rain",
        unit: "%",
        step: 1,
        about: "For the whole day, not for this hour.",
    },
    air: {
        name: "Air quality",
        unit: "AQI",
        step: 1,
        about: "US index: a higher number is worse air.",
    },
};

/** Values on a regular grid, row by row from the south west. */
export interface WeatherField {
    /** West, south, east, north. */
    box: [number, number, number, number];
    columns: number;
    rows: number;
    values: number[];
    /** What time the values are for, and when they were loaded. */
    at: number;
    loadedAt: number;
}

type Spot = { lat: number; lng: number };

export const isWhole = (field: WeatherField | undefined) =>
    !!field &&
    field.columns > 1 &&
    field.rows > 1 &&
    field.values.length === field.columns * field.rows &&
    field.values.every(Number.isFinite);

/** Between the points of the grid; outside of it, as at its edge. */
export const valueAt = (
    field: Pick<WeatherField, "box" | "columns" | "rows" | "values">,
    { lat, lng }: Spot,
) => {
    const [west, south, east, north] = field.box;
    const { columns, rows, values } = field;
    const place = (share: number, count: number) => {
        const x = Math.min(1, Math.max(0, share)) * (count - 1);
        const low = Math.min(count - 2, Math.floor(x));
        return [low, x - low];
    };
    const [i, x] = place((lng - west) / (east - west), columns);
    const [j, y] = place((lat - south) / (north - south), rows);
    const at = (column: number, row: number) => values[row * columns + column];
    return (
        (at(i, j) * (1 - x) + at(i + 1, j) * x) * (1 - y) +
        (at(i, j + 1) * (1 - x) + at(i + 1, j + 1) * x) * y
    );
};

/** As it is shown and compared: whoever reads the same number is equal. */
export const rounded = (metric: Metric, value: number) => {
    const { step } = METRICS[metric];
    // Not -0
    return Number((Math.round(value / step) * step).toFixed(1)) + 0;
};

export const weatherText = (
    metric: Metric,
    value: number,
    imperial = false,
) => {
    const shown = rounded(metric, value);
    if (imperial && metric === "temperature") {
        return `${(shown * 1.8 + 32).toFixed(1)} °F`;
    }
    if (imperial && metric === "wind") {
        return `${(shown / 1.609344).toFixed(1)} mph`;
    }
    const { unit, step } = METRICS[metric];
    return `${shown.toFixed(step < 1 ? 1 : 0)} ${unit}`;
};

export const compareWeather = (
    metric: Metric,
    field: WeatherField,
    hiders: Spot,
    seekers: Spot,
) => {
    const own = rounded(metric, valueAt(field, hiders));
    const theirs = rounded(metric, valueAt(field, seekers));
    return own === theirs ? "equal" : own > theirs ? "higher" : "lower";
};

/** How far the values are from a flat slope, in the worst cell of the grid. */
const twist = ({ columns, rows, values }: WeatherField) => {
    let most = 0;
    for (let j = 0; j < rows - 1; j++) {
        for (let i = 0; i < columns - 1; i++) {
            const n = j * columns + i;
            const off =
                values[n] +
                values[n + columns + 1] -
                values[n + 1] -
                values[n + columns];
            most = Math.max(most, Math.abs(off));
        }
    }
    return most;
};

/** Parts each cell of the grid is cut in, to follow the values between. */
const FINER = 4;

/**
 * Where the hiders can be after this answer; null for nowhere. Where the values
 * are equal they may say either, so those places stay with both answers.
 */
export const weatherRegion = (
    metric: Metric,
    field: WeatherField,
    seekers: Spot,
    higher: boolean,
): Feature<Polygon | MultiPolygon> | null => {
    const [west, south, east, north] = field.box;
    const columns = (field.columns - 1) * FINER + 1;
    const rows = (field.rows - 1) * FINER + 1;
    const points = [];
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < columns; i++) {
            const lng = west + ((east - west) * i) / (columns - 1);
            const lat = south + ((north - south) * j) / (rows - 1);
            points.push(
                turf.point([lng, lat], { v: valueAt(field, { lat, lng }) }),
            );
        }
    }
    const theirs = rounded(metric, valueAt(field, seekers));
    // A hair wider, so that no value lies exactly on the line, and by as much
    // as a straight line can be off the curved one between the points: never
    // rule out a place where the answer would have been right
    const half =
        METRICS[metric].step / 2 + 1e-6 + twist(field) / FINER ** 2 / 2;
    const far = 1e6;
    const bands = turf.isobands(
        turf.featureCollection(points),
        higher ? [theirs - half, far] : [-far, theirs + half],
        { zProperty: "v" },
    );
    const parts = bands.features.filter((f) => f.geometry.coordinates.length);
    if (parts.length === 0) return null;
    return parts.length === 1
        ? parts[0]
        : turf.union(turf.featureCollection(parts));
};

/* The grid to ask for */

/** About as fine as the weather models are, in km. */
const FINEST_KM = 2;
const POINTS = 49;
const EDGE_KM = 3;

/** A grid of some 60 points over an area, however large that is. */
export const gridFor = ([west, south, east, north]: [
    number,
    number,
    number,
    number,
]): Pick<WeatherField, "box" | "columns" | "rows"> => {
    const kmLat = 111.2;
    const kmLng = Math.max(
        10,
        kmLat * Math.cos((((south + north) / 2) * Math.PI) / 180),
    );
    const box = [
        west - EDGE_KM / kmLng,
        south - EDGE_KM / kmLat,
        east + EDGE_KM / kmLng,
        north + EDGE_KM / kmLat,
    ].map((x) => Number(x.toFixed(3))) as WeatherField["box"];
    const width = (box[2] - box[0]) * kmLng;
    const height = (box[3] - box[1]) * kmLat;
    const step = Math.max(FINEST_KM, Math.sqrt((width * height) / POINTS));
    const count = (km: number) => Math.min(15, Math.round(km / step) + 1);
    return {
        box,
        columns: Math.max(2, count(width)),
        rows: Math.max(2, count(height)),
    };
};

export const gridPoints = ({
    box: [west, south, east, north],
    columns,
    rows,
}: Pick<WeatherField, "box" | "columns" | "rows">) =>
    Array.from({ length: columns * rows }, (_, n) => ({
        lng: west + ((east - west) * (n % columns)) / (columns - 1),
        lat: south + ((north - south) * Math.floor(n / columns)) / (rows - 1),
    }));
