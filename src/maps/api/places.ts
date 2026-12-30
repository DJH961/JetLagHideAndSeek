import * as turf from "@turf/turf";
import type { BBox, Feature, FeatureCollection, Point } from "geojson";

import { arcDistance } from "@/maps/geo-utils";
import type { APILocations, Units } from "@/maps/schema";

import { throwIfAborted } from "./abort";
import { readCache, writeCache } from "./cache";
import { isHonorary, LOCATION_FIRST_TAG, OVERPASS_HOSTS } from "./constants";
import { prettifyLocation } from "./geo";
import { fetchOverpass, requestQuietly, storeOverpass } from "./overpass";
import type {
    EncompassingTentacleQuestionSchema,
    HomeGameMatchingQuestions,
    HomeGameMeasuringQuestions,
    RequestOptions,
} from "./types";
import { CacheType } from "./types";

export type TentacleLocationQuery = Pick<
    EncompassingTentacleQuestionSchema,
    "lat" | "lng" | "radius" | "unit" | "locationType"
>;

export interface PlaceProperties {
    /** OSM id, such as "node/123" */
    id: string;
    name: string;
}

export type Places = FeatureCollection<Point, PlaceProperties>;

/** [west, south, east, north] */
type Bounds = [number, number, number, number];

const PREPARED_KEY = "https://jetlag.invalid/prepared-places";
// Independent of the selected host, so that changing it keeps prepared data.
const KEY_BASE = Object.values(OVERPASS_HOSTS)[0];
const CELL_DEGREES = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10];
const SEARCH_MILES = [30, 60, 120, 240];
const METERS_PER_DEGREE = 111_000;
const TYPE_ORDER = ["relation", "way", "node"];

const placesFilter = (type: APILocations, [w, s, e, n]: Bounds) =>
    `nwr["${LOCATION_FIRST_TAG[type]}"="${type}"](${s},${w},${n},${e});`;

const placesQuery = (type: APILocations, bounds: Bounds) =>
    `[out:json][timeout:25];${placesFilter(type, bounds)}out center tags;`;

const parsePlaces = (data: any): Places => {
    const elements = [...data.elements].sort(
        (a: any, b: any) =>
            TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) ||
            a.id - b.id,
    );
    const byName = new Map<string, { type: string; coords: number[] }[]>();
    const places: Feature<Point, PlaceProperties>[] = [];

    for (const element of elements) {
        if (isHonorary(element.tags)) continue;
        const name = element.tags?.["name:en"] ?? element.tags?.name;
        const lon = element.center?.lon ?? element.lon;
        const lat = element.center?.lat ?? element.lat;
        if (!name || typeof lon !== "number" || typeof lat !== "number") {
            continue;
        }

        const coords = [lon, lat];
        const namesakes = byName.get(name) ?? [];
        // One place is often mapped both as an outline and as a node.
        const duplicate = namesakes.some(
            (other) =>
                other.type !== element.type &&
                turf.distance(other.coords, coords, { units: "meters" }) <= 100,
        );
        if (duplicate) continue;

        byName.set(name, [...namesakes, { type: element.type, coords }]);
        places.push(
            turf.point(coords, { id: `${element.type}/${element.id}`, name }),
        );
    }

    return turf.featureCollection(places);
};

const queryPlaces = async (
    type: APILocations,
    bbox: Bounds,
    cacheType: CacheType,
    options: RequestOptions,
) =>
    parsePlaces(
        await fetchOverpass(
            placesQuery(type, bbox),
            cacheType,
            options,
            KEY_BASE,
        ),
    );

interface Prepared {
    type: APILocations;
    bbox: Bounds;
}

const readPrepared = async (): Promise<Prepared[]> => {
    const response = await readCache(PREPARED_KEY, CacheType.PERMANENT_CACHE);
    if (!response) return [];
    try {
        return await response.json();
    } catch {
        return [];
    }
};

const contains = (outer: Bounds, inner: Bounds) =>
    outer[0] <= inner[0] &&
    outer[1] <= inner[1] &&
    outer[2] >= inner[2] &&
    outer[3] >= inner[3];

const circleBounds = (
    lat: number,
    lng: number,
    radius: number,
    unit: Units,
): Bounds => {
    const meters = turf.convertLength(radius, unit, "meters") * 1.01;
    const dLat = meters / METERS_PER_DEGREE;
    const furthestLat = Math.min(89, Math.abs(lat) + dLat);
    const dLng = dLat / Math.cos((furthestLat * Math.PI) / 180);
    return [
        Math.max(-180, lng - dLng),
        Math.max(-90, lat - dLat),
        Math.min(180, lng + dLng),
        Math.min(90, lat + dLat),
    ];
};

/** Widens bounds to a grid, so that nearby circles share one query. */
const snapToGrid = ([w, s, e, n]: Bounds): Bounds => {
    const half = (n - s) / 4;
    const cell =
        CELL_DEGREES.find((size) => size >= half) ??
        CELL_DEGREES[CELL_DEGREES.length - 1];
    const snap = (value: number, round: (x: number) => number, max: number) =>
        Number(
            Math.max(-max, Math.min(max, round(value / cell) * cell)).toFixed(
                4,
            ),
        );
    return [
        snap(w, Math.floor, 180),
        snap(s, Math.floor, 90),
        snap(e, Math.ceil, 180),
        snap(n, Math.ceil, 90),
    ];
};

const within = (places: Places, [w, s, e, n]: Bounds): Places =>
    turf.featureCollection(
        places.features.filter(({ geometry: { coordinates } }) => {
            const [lng, lat] = coordinates;
            return lng >= w && lng <= e && lat >= s && lat <= n;
        }),
    );

/** All named places of one type in a [west, south, east, north] box. */
export const getPlaces = async (
    locationType: APILocations,
    bbox: BBox,
    options: RequestOptions = {},
): Promise<Places> => {
    const bounds = bbox.slice(0, 4) as Bounds;
    const prepared = (await readPrepared()).find(
        (x) => x.type === locationType && contains(x.bbox, bounds),
    );
    if (prepared) {
        return within(
            await queryPlaces(
                locationType,
                prepared.bbox,
                CacheType.PERMANENT_CACHE,
                options,
            ),
            bounds,
        );
    }
    return queryPlaces(locationType, bounds, CacheType.CACHE, options);
};

let registryWrite: Promise<unknown> = Promise.resolve();

const rememberPrepared = (entry: Prepared) => {
    const write = registryWrite.then(async () => {
        const others = (await readPrepared()).filter(
            (x) => !(x.type === entry.type && contains(entry.bbox, x.bbox)),
        );
        await writeCache(
            PREPARED_KEY,
            new Response(JSON.stringify([...others, entry])),
            CacheType.PERMANENT_CACHE,
        );
    });
    registryWrite = write.catch(() => {});
    return write;
};

const PLACES_PATTERN =
    /^\[out:json\]\[timeout:25\];nwr\["(\w+)"="(\w+)"\]\(([-\d.e]+),([-\d.e]+),([-\d.e]+),([-\d.e]+)\);out center tags;$/;

/** Makes places cached from another phone count as prepared here. */
export const registerPreparedPlaces = async (query: string) => {
    const match = PLACES_PATTERN.exec(query);
    if (!match) return;
    const [, key, type, s, w, n, e] = match;
    const bbox = [w, s, e, n].map(Number) as Bounds;
    if (
        LOCATION_FIRST_TAG[type as APILocations] !== key ||
        !bbox.every(Number.isFinite)
    ) {
        return;
    }
    await rememberPrepared({ type: type as APILocations, bbox });
};

/**
 * Downloads the types that are not cached yet in one request, as Overpass
 * refuses many in a row, and caches each like an answer to its own query.
 */
const downloadTogether = async (
    types: APILocations[],
    bounds: Bounds,
    signal: AbortSignal,
) => {
    const cached = await Promise.all(
        types.map((type) =>
            readCache(
                `${KEY_BASE}?data=${encodeURIComponent(placesQuery(type, bounds))}`,
                CacheType.PERMANENT_CACHE,
            ),
        ),
    );
    const missing = types.filter((_, i) => !cached[i]);
    if (missing.length < 2) return;

    const data = await requestQuietly(
        `[out:json][timeout:25];(${missing.map((type) => placesFilter(type, bounds)).join("")});out center tags;`,
        signal,
    );
    if (!data) return;
    for (const type of missing) {
        const elements = data.elements.filter(
            (x: any) => x.tags?.[LOCATION_FIRST_TAG[type]] === type,
        );
        await storeOverpass(
            placesQuery(type, bounds),
            CacheType.PERMANENT_CACHE,
            JSON.stringify({ ...data, elements }),
            true,
        );
    }
};

/**
 * Loads and permanently stores the places of `types` inside `bbox`, so that
 * later searches inside it need no network.
 */
export const preparePlaces = async (
    types: APILocations[],
    bbox: BBox,
    {
        signal,
        onProgress,
        onData,
    }: {
        signal?: AbortSignal;
        onData?: RequestOptions["onData"];
        onProgress?: (done: number, total: number, type: APILocations) => void;
    } = {},
): Promise<{ failed: APILocations[] }> => {
    const bounds = bbox.slice(0, 4) as Bounds;
    const failed: APILocations[] = [];
    let done = 0;

    // Types it can't provide are downloaded one by one below
    await downloadTogether(
        types,
        bounds,
        signal ?? new AbortController().signal,
    );

    await Promise.all(
        types.map(async (type) => {
            try {
                await queryPlaces(type, bounds, CacheType.PERMANENT_CACHE, {
                    signal,
                    onData,
                });
                await rememberPrepared({ type, bbox: bounds });
                // Without a working Cache API nothing was actually stored.
                const stored = (await readPrepared()).some(
                    (x) => x.type === type && contains(x.bbox, bounds),
                );
                if (!stored) failed.push(type);
            } catch {
                failed.push(type);
            }
            throwIfAborted(signal);
            onProgress?.(++done, types.length, type);
        }),
    );

    return { failed };
};

const placesInCircle = async (
    places: Places,
    lat: number,
    lng: number,
    radius: number,
    unit: Units,
): Promise<Places> => {
    const center = turf.point([lng, lat]);
    const distances = await Promise.all(
        places.features.map((place) => arcDistance(center, place, unit)),
    );
    return turf.featureCollection(
        places.features.filter((_, i) => distances[i] <= radius),
    );
};

export const findTentacleLocations = async (
    question: TentacleLocationQuery,
    text: string = "Determining tentacle locations...",
    options: RequestOptions = {},
): Promise<Places> => {
    const { lat, lng, radius, unit, locationType } = question;
    const bounds = circleBounds(lat, lng, radius, unit);
    const prepared = (await readPrepared()).some(
        (x) => x.type === locationType && contains(x.bbox, bounds),
    );
    const places = await getPlaces(
        locationType,
        prepared ? bounds : snapToGrid(bounds),
        { ...options, loadingText: options.loadingText ?? text },
    );
    throwIfAborted(options.signal);
    return placesInCircle(places, lat, lng, radius, unit);
};

/** The nearest place from prepared data, when it is certainly the nearest. */
const nearestPrepared = async (
    type: APILocations,
    lat: number,
    lng: number,
    options: RequestOptions,
) => {
    const point = turf.point([lng, lat]);
    for (const entry of await readPrepared()) {
        if (entry.type !== type) continue;
        if (!contains(entry.bbox, [lng, lat, lng, lat])) continue;
        const places = await queryPlaces(
            type,
            entry.bbox,
            CacheType.PERMANENT_CACHE,
            options,
        );
        if (places.features.length === 0) continue;
        const nearest = turf.nearestPoint(point, places);
        const miles = await arcDistance(point, nearest, "miles");
        if (
            miles <= SEARCH_MILES[SEARCH_MILES.length - 1] &&
            contains(entry.bbox, circleBounds(lat, lng, miles, "miles"))
        ) {
            return nearest;
        }
    }
    return undefined;
};

export const nearestToQuestion = async (
    question: HomeGameMatchingQuestions | HomeGameMeasuringQuestions,
    options: RequestOptions = {},
) => {
    const { lat, lng, type } = question;
    const prepared = await nearestPrepared(type, lat, lng, options);
    if (prepared) return prepared;

    for (const radius of SEARCH_MILES) {
        const instances = await findTentacleLocations(
            { lat, lng, radius, unit: "miles", locationType: type },
            "Finding matching locations...",
            options,
        );
        if (instances.features.length > 0) {
            return turf.nearestPoint(turf.point([lng, lat]), instances);
        }
    }

    throw new Error(
        `No ${prettifyLocation(type).toLowerCase()} found within ${SEARCH_MILES[SEARCH_MILES.length - 1]} miles`,
    );
};
