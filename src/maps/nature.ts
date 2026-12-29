/**
 * Matching questions of expert mode about the land itself: countries, land
 * masses, seas, ecoregions and heights. Every phone gets the same data and
 * works out the same area. What is sent is the box around the game area only.
 *
 * Countries and land: Natural Earth, as in the package world-atlas. Seas:
 * `scripts/build-seas.py`. Ecoregions: RESOLVE 2017, CC BY 4.0. Heights:
 * Terrain Tiles of AWS Open Data.
 */
import * as turf from "@turf/turf";
import type { Feature, MultiPolygon, Polygon, Position } from "geojson";

import { mapGeoJSON, polyGeoJSON } from "@/lib/context";
import { isSingleOn } from "@/lib/game/expertParts";

import { readCache, writeCache } from "./api/cache";
import { CacheType, type RequestOptions } from "./api/types";
import {
    type Box,
    nearestRegion,
    nearestShape,
    type Shape,
} from "./nearestShape";
import { gridPoints, valueAt, type WeatherField } from "./weather";

export const NATURE_TYPES = [
    "foreign-country",
    "landmass",
    "elevation",
    "ecoregion",
    "sea",
] as const;
export type NatureType = (typeof NATURE_TYPES)[number];

export const isNatureType = (type: string): type is NatureType =>
    (NATURE_TYPES as readonly string[]).includes(type);

/** Whether one of these can be asked, so that its data is needed. */
export const hasNature = (rules: Parameters<typeof isSingleOn>[1]) =>
    NATURE_TYPES.some((type) => isSingleOn(`matching:${type}`, rules));

type Spot = { lat: number; lng: number };
type Area = Feature<Polygon | MultiPolygon>;

/** The game area with a margin, and the pin where that is outside of it. */
export const natureBox = ({ lat, lng }: Spot): Box => {
    const area = polyGeoJSON.get() ?? mapGeoJSON.get();
    const [west, south, east, north] = area?.features.length
        ? turf.bbox(area)
        : [lng - 0.5, lat - 0.5, lng + 0.5, lat + 0.5];
    const edge = 0.05;
    // Rounded outwards, so that a pin which moves a little asks nothing new
    const low = (x: number) => Math.floor((x - edge) * 10) / 10;
    const high = (x: number) => Math.ceil((x + edge) * 10) / 10;
    return [
        Math.max(-180, low(Math.min(west, lng))),
        Math.max(-85, low(Math.min(south, lat))),
        Math.min(180, high(Math.max(east, lng))),
        Math.min(85, high(Math.max(north, lat))),
    ];
};

/* Loading */

class NatureError extends Error {}

const load = async (
    url: string,
    { signal }: RequestOptions,
    usable: (response: Response) => Promise<boolean> = async () => true,
) => {
    const cached = await readCache(url, CacheType.PERMANENT_CACHE);
    if (cached) return cached;
    let response: Response;
    try {
        response = await fetch(url, { signal });
    } catch (error) {
        signal?.throwIfAborted();
        throw new NatureError(
            "Could not load the map data. Try again online.",
            {
                cause: error,
            },
        );
    }
    // Some services answer an error as if all were well
    if (!response.ok || !(await usable(response.clone()))) {
        throw new NatureError("The map data is not available now.");
    }
    await writeCache(url, response, CacheType.PERMANENT_CACHE);
    return response;
};

/** Once per visit; a failure does not stay. */
const once = <T>(make: (options: RequestOptions) => Promise<T>) => {
    let kept: T | undefined;
    return async (options: RequestOptions = {}) =>
        (kept ??= await make(options));
};

/** The borders of a TopoJSON file, which countries share with each other. */
export const readTopology = (topology: any) => {
    const { scale, translate } = topology.transform;
    const arcs: Position[][] = topology.arcs.map((arc: number[][]) => {
        let [x, y] = [0, 0];
        return arc.map(([dx, dy]) => {
            x += dx;
            y += dy;
            return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
        });
    });
    const ring = (list: number[]) => {
        const points: Position[] = [];
        for (const index of list) {
            // Backwards for ~index; the first corner is the last one before
            const arc = index < 0 ? [...arcs[~index]].reverse() : arcs[index];
            for (let i = points.length ? 1 : 0; i < arc.length; i++) {
                points.push(arc[i]);
            }
        }
        return points;
    };
    const polygons = (geometry: any): Position[][][] =>
        (geometry.type === "Polygon"
            ? [geometry.arcs]
            : geometry.type === "MultiPolygon"
              ? geometry.arcs
              : []
        ).map((rings: number[][]) => rings.map(ring));
    return polygons;
};

const atlas = once(async (options) => {
    const response = await load(
        `${import.meta.env.BASE_URL}/countries10.json`,
        options,
    );
    const topology = await response.json();
    const polygons = readTopology(topology);
    const { countries, land } = topology.objects;
    return {
        countries: countries.geometries.map((x: any) => ({
            name: x.properties.name as string,
            polygons: polygons(x),
        })) as Shape[],
        land: (land.geometries ?? [land])
            .flatMap(polygons)
            .map((rings: Position[][]) => ({
                name: "The same land",
                polygons: [rings],
            })) as Shape[],
    };
});

const seas = once(
    async (options) =>
        (await (
            await load(`${import.meta.env.BASE_URL}/seas.json`, options)
        ).json()) as Shape[],
);

const ECOREGIONS =
    "https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/Resolve_Ecoregions/FeatureServer/0/query";

const ecoregions = async (box: Box, options: RequestOptions) => {
    // Coarser for a large area, which would be too much otherwise
    const offset = Math.min(
        0.01,
        Math.max(0.001, (box[2] - box[0]) / 1000),
    ).toFixed(3);
    const url = `${ECOREGIONS}?where=1%3D1&geometry=${box.map((x) => x.toFixed(1))}&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=ECO_NAME&outSR=4326&geometryPrecision=3&maxAllowableOffset=${offset}&f=geojson`;
    const response = await load(url, options, async (x) =>
        Array.isArray((await x.json().catch(() => null))?.features),
    );
    const { features } = (await response.json()) as { features: Area[] };
    return features.map(
        (f): Shape => ({
            name: f.properties!.ECO_NAME,
            polygons:
                f.geometry.type === "Polygon"
                    ? [f.geometry.coordinates]
                    : f.geometry.coordinates,
        }),
    );
};

/* Heights */

/** Heights in metres, row by row from the south west. */
export type Heights = Pick<WeatherField, "box" | "columns" | "rows" | "values">;

const TILE = 256;
const HEIGHT_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
/** Points along the longer side; more would be slow on a phone. */
const HEIGHT_POINTS = 160;

const toWorld = (lng: number, lat: number): [number, number] => {
    const sin = Math.sin((lat * Math.PI) / 180);
    return [
        lng / 360 + 0.5,
        0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
    ];
};
export const decodeHeight = (r: number, g: number, b: number) =>
    r * 256 + g + b / 256 - 32768;

/** The colours of a tile as RGBA; replaced in tests, which have no canvas. */
export const pictures = {
    read: async (response: Response): Promise<Uint8ClampedArray> => {
        const picture = await createImageBitmap(await response.blob(), {
            // The colours are numbers: nothing may touch them
            colorSpaceConversion: "none",
            premultiplyAlpha: "none",
        });
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = TILE;
        const context = canvas.getContext("2d", { willReadFrequently: true })!;
        context.drawImage(picture, 0, 0);
        return context.getImageData(0, 0, TILE, TILE).data;
    },
};

const heightsFor = async (
    box: Box,
    options: RequestOptions,
): Promise<Heights> => {
    const [x0, y0] = toWorld(box[0], box[3]);
    const [x1, y1] = toWorld(box[2], box[1]);
    const size = Math.max(x1 - x0, y1 - y0);
    const zoom = Math.min(
        12,
        Math.max(0, Math.ceil(Math.log2(HEIGHT_POINTS / size / TILE))),
    );
    const across = 2 ** zoom;
    const tiles = new Map<string, Uint8ClampedArray>();
    const wanted: [number, number][] = [];
    const last = (v: number) => Math.min(across - 1, Math.floor(v * across));
    for (let y = last(y0); y <= last(y1); y++) {
        for (let x = last(x0); x <= last(x1); x++) wanted.push([x, y]);
    }
    await Promise.all(
        wanted.map(async ([x, y]) => {
            const response = await load(
                `${HEIGHT_TILES}/${zoom}/${x}/${y}.png`,
                options,
            );
            tiles.set(`${x},${y}`, await pictures.read(response));
        }),
    );
    const pixel = (px: number, py: number) => {
        const max = across * TILE - 1;
        const x = Math.min(max, Math.max(0, px));
        const y = Math.min(max, Math.max(0, py));
        const tile = tiles.get(
            `${Math.floor(x / TILE)},${Math.floor(y / TILE)}`,
        );
        if (!tile) return null;
        const at = ((y % TILE) * TILE + (x % TILE)) * 4;
        return decodeHeight(tile[at], tile[at + 1], tile[at + 2]);
    };
    const { columns, rows } = heightGrid(box);
    const values = gridPoints({ box, columns, rows }).map(({ lng, lat }) => {
        const [x, y] = toWorld(lng, lat);
        // Between the four pixels around it
        const px = x * across * TILE - 0.5;
        const py = y * across * TILE - 0.5;
        const [ix, iy] = [Math.floor(px), Math.floor(py)];
        let [sum, weight] = [0, 0];
        for (const [dx, dy] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
        ]) {
            const value = pixel(ix + dx, iy + dy);
            if (value === null) continue;
            const share =
                Math.abs(1 - dx - (px - ix)) * Math.abs(1 - dy - (py - iy));
            sum += value * share;
            weight += share;
        }
        return weight ? sum / weight : 0;
    });
    return { box, columns, rows, values };
};

const heightGrid = ([west, south, east, north]: Box) => {
    const wide =
        (east - west) * Math.cos((((south + north) / 2) * Math.PI) / 180);
    const high = north - south;
    const step = Math.max(wide, high) / HEIGHT_POINTS;
    return {
        columns: Math.max(2, Math.ceil(wide / step) + 1),
        rows: Math.max(2, Math.ceil(high / step) + 1),
    };
};

export const heightAt = (heights: Heights, at: Spot) => valueAt(heights, at);

/** So much above and below counts as the same; at least so many metres. */
const BAND = 0.3;
const LEAST_BAND = 5;

export const heightBand = (height: number): [number, number] => {
    const by = Math.max(LEAST_BAND, Math.abs(height) * BAND);
    return [height - by, height + by];
};

export const heightRegion = (heights: Heights, pin: Spot): Area | null => {
    const points = gridPoints(heights).map(({ lng, lat }, n) =>
        turf.point([lng, lat], { v: heights.values[n] }),
    );
    const bands = turf.isobands(
        turf.featureCollection(points),
        heightBand(heightAt(heights, pin)),
        { zProperty: "v" },
    );
    return (bands.features.find((f) => f.geometry.coordinates.length) ??
        null) as Area | null;
};

/* The questions */

/** One result per box: the seekers ask, and the map and card both need it. */
const lastOf = <T>(make: (box: Box, options: RequestOptions) => Promise<T>) => {
    let last: { key: string; value: T } | null = null;
    return async (box: Box, options: RequestOptions) => {
        const key = box.join();
        if (last?.key !== key) last = { key, value: await make(box, options) };
        return last.value;
    };
};
const heightsOf = lastOf(heightsFor);
const ecoregionsOf = lastOf(ecoregions);

const shapesFor = async (
    type: Exclude<NatureType, "elevation">,
    box: Box,
    options: RequestOptions,
): Promise<Shape[]> => {
    switch (type) {
        case "foreign-country":
            return (await atlas(options)).countries;
        case "landmass":
            return (await atlas(options)).land;
        case "sea":
            return seas(options);
        case "ecoregion":
            return ecoregionsOf(box, options);
    }
};

/** The area of a "yes"; false when nobody can tell, so nothing is ruled out. */
export const natureBoundary = async (
    type: NatureType,
    pin: Spot,
    options: RequestOptions = {},
): Promise<Area | false> => {
    const box = natureBox(pin);
    if (type === "elevation") {
        return heightRegion(await heightsOf(box, options), pin) ?? false;
    }
    const shapes = await shapesFor(type, box, options);
    options.signal?.throwIfAborted();
    return (
        nearestRegion(shapes, box, pin, {
            foreign: type === "foreign-country",
            exact: type === "landmass" || type === "ecoregion",
        }) ?? false
    );
};

/** What it is at the seekers' pin: "Belgium", "North Sea", "302 m". */
export const natureName = async (
    type: NatureType,
    pin: Spot,
    options: RequestOptions = {},
): Promise<string | null> => {
    const box = natureBox(pin);
    if (type === "elevation") {
        const height = heightAt(await heightsOf(box, options), pin);
        const [low, high] = heightBand(height).map(Math.round);
        return `${Math.round(height)} m; the same is ${low} to ${high} m`;
    }
    const found = nearestShape(
        await shapesFor(type, box, options),
        pin,
        type === "foreign-country",
    );
    if (!found) return null;
    if (type !== "landmass") return found.shape.name;
    const area = turf.area(turf.multiPolygon(found.shape.polygons)) / 1e6;
    return `Connected land of ${area < 10 ? area.toFixed(1) : Math.round(area).toLocaleString("en")} km²`;
};

/** Gets all of it while there is a connection. */
export const preloadNature = async () => {
    const area = polyGeoJSON.get() ?? mapGeoJSON.get();
    if (!area?.features.length) return;
    const [west, south, east, north] = turf.bbox(area);
    const box = natureBox({ lat: (south + north) / 2, lng: (west + east) / 2 });
    await Promise.allSettled([
        atlas(),
        seas(),
        ecoregionsOf(box, {}),
        heightsOf(box, {}),
    ]);
};
