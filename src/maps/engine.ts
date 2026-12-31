import * as turf from "@turf/turf";
import type {
    Feature,
    FeatureCollection,
    MultiPolygon,
    Polygon,
} from "geojson";

import {
    additionalMapGeoLocations,
    mapGeoLocation,
    polyGeoJSON,
} from "@/lib/context";
import { breathe, isPinMoving } from "@/lib/pinMove";
import type { Question } from "@/maps/schema";

import { type RequestOptions, throwIfAborted } from "./api";
import {
    atOnce,
    holedMask,
    inSteps,
    overlapSteps,
    quickMask,
    safeUnion,
    type Steps,
} from "./geo-utils";
import { isNone } from "./none";
import { adjustPerMatching } from "./questions/matching";
import { adjustPerMeasuring } from "./questions/measuring";
import { adjustPerRadius } from "./questions/radius";
import { adjustPerTentacle, tentaclePartition } from "./questions/tentacles";
import { adjustPerThermometer } from "./questions/thermometer";
import { adjustPerWeather } from "./questions/weather";

export type Area = Feature<Polygon | MultiPolygon>;
export type MapArea = FeatureCollection<Polygon | MultiPolygon>;

/**
 * Without any place within reach, "not within reach" is true everywhere.
 * Rejects when that cannot be loaded, as a cut may then be wrong.
 */
const hasNoPlace = async (data: any, options: RequestOptions) =>
    (await tentaclePartition(data, options)).points.features.length === 0;

export async function adjustMapGeoDataForQuestion(
    question: any,
    mapGeoData: any,
    options: RequestOptions = {},
): Promise<any> {
    throwIfAborted(options.signal);
    if (question.data.hidden || question.data.answered === false) {
        return mapGeoData;
    }

    switch (question?.id) {
        case "radius":
            return adjustPerRadius(question.data, mapGeoData, options);
        case "thermometer":
            return adjustPerThermometer(question.data, mapGeoData);
        case "tentacles":
            if (question.data.location === false) {
                // With no place to name, that answer tells nothing
                if (await hasNoPlace(question.data, options)) return mapGeoData;
                return adjustPerRadius(
                    { ...question.data, within: false },
                    mapGeoData,
                    options,
                );
            }
            return adjustPerTentacle(question.data, mapGeoData, options);
        case "matching":
            if (isNone(question)) return mapGeoData;
            return adjustPerMatching(question.data, mapGeoData, options);
        case "measuring":
            if (isNone(question)) return mapGeoData;
            return adjustPerMeasuring(question.data, mapGeoData, options);
        case "weather":
            return adjustPerWeather(question.data, mapGeoData);
        default:
            return mapGeoData;
    }
}

// Room for one tentacle preview with hundreds of places
const MAX_CACHED_AREAS = 500;
const areaCache = new WeakMap<MapArea, Map<string, Area | null>>();
const unions = new WeakMap<MapArea, Area | null>();

const unionOf = (mapData: MapArea) => {
    let union = unions.get(mapData);
    if (union === undefined) {
        union = mapData.features.length === 0 ? null : safeUnion(mapData);
        unions.set(mapData, union);
    }
    return union;
};

/** Areas which came out of a play area, so that they need no cutting again. */
const cutFrom = new WeakMap<Area, Area>();
const isCutFrom = (area: Area, base: Area) => cutFrom.get(area) === base;

const objectIds = new WeakMap<object, number>();
let nextObjectId = 0;

const identify = (value: unknown) => {
    if (typeof value !== "object" || value === null) return value;
    let id = objectIds.get(value);
    if (id === undefined) {
        id = ++nextObjectId;
        objectIds.set(value, id);
    }
    return id;
};

/** Fields which only change how a question is shown or edited. */
const IGNORED_FIELDS = new Set([
    "color",
    "colorA",
    "colorB",
    "collapsed",
    "pinHidden",
    "pinLocked",
    "drag",
    "hidden",
    "answered",
    // Filled in while evaluating
    "zoneName",
]);

const listIds = new Map<string, number>();

/** A short stand-in for a long list of places, compared by content. */
const identifyList = (list: unknown) => {
    const text = JSON.stringify(list);
    let id = listIds.get(text);
    if (id === undefined) {
        id = ++nextObjectId;
        listIds.set(text, id);
        if (listIds.size > 20) listIds.delete(listIds.keys().next().value!);
    }
    return id;
};

const questionKey = (question: Question) => {
    const data = JSON.stringify(question.data, (key, value) => {
        if (IGNORED_FIELDS.has(key)) return undefined;
        if (key === "places" && Array.isArray(value)) {
            return identifyList(value);
        }
        if (value && typeof value === "object" && !Array.isArray(value)) {
            return Object.fromEntries(
                Object.keys(value)
                    .sort()
                    .map((k) => [k, value[k]]),
            );
        }
        return value;
    });
    // These also read the chosen zone from outside the question.
    const zone =
        question.id === "matching" || question.id === "measuring"
            ? [
                  polyGeoJSON.get(),
                  mapGeoLocation.get(),
                  additionalMapGeoLocations.get(),
              ].map(identify)
            : [];
    return `${question.id}:${data}:${zone.join(",")}`;
};

/**
 * What of a hiding zone counts at the edge of the map: by default only the part
 * on the map, with "zone" the whole circle.
 */
export const withinEdge = (
    zone: Area,
    gameArea: MapArea | null | undefined,
    edge: "inside" | "zone" = "inside",
): Area => {
    if (edge === "zone" || !gameArea?.features.length) return zone;
    const area = unionOf(gameArea);
    // A station off the map keeps its circle
    return (
        (area && turf.intersect(turf.featureCollection([zone, area]))) || zone
    );
};

export const leavesMap = (zone: Area, gameArea: MapArea) => {
    const area = unionOf(gameArea);
    return !!area && !!turf.difference(turf.featureCollection([zone, area]));
};

/** Between heavy steps: in the browser, or while a pin is being placed. */
const pause = (signal?: AbortSignal) =>
    typeof window !== "undefined" || isPinMoving()
        ? breathe(signal)
        : undefined;

/**
 * The part of `mapData` that is still possible given this one question, or
 * null when nothing is left. Independent of all other questions, and cached
 * per `mapData` object and relevant question content (not colour, collapsed
 * state or lock), so unchanged questions are free. Rejects with an AbortError
 * when `signal` aborts and with OverpassError when data can't be loaded.
 */
export const computeQuestionArea = async (
    question: Question,
    mapData: MapArea,
    signal?: AbortSignal,
): Promise<Area | null> => {
    throwIfAborted(signal);
    if (question.data.hidden || question.data.answered === false) {
        return unionOf(mapData);
    }

    let cache = areaCache.get(mapData);
    if (!cache) {
        cache = new Map();
        areaCache.set(mapData, cache);
    }
    const key = questionKey(question);
    const cached = cache.get(key);
    if (cached !== undefined) return cached;

    // The question may be edited while its data is loading.
    // Lists of places are only read, and copying long ones is slow.
    const { places, ...data } = question.data as any;
    const snapshot = structuredClone({ ...question, data }) as any;
    if (places !== undefined) snapshot.data.places = places;
    let area: Area | null = null;
    if (mapData.features.length > 0) {
        await pause(signal);
        const result = await adjustMapGeoDataForQuestion(snapshot, mapData, {
            signal,
        });
        await pause(signal);
        if (result === mapData) area = unionOf(mapData);
        else if (result?.type === "FeatureCollection") {
            area = result.features.length ? safeUnion(result) : null;
        } else area = result ?? null;
    }
    throwIfAborted(signal);

    const zoneName = snapshot.data.cat?.zoneName;
    if (zoneName !== undefined) {
        const data = question.data as any;
        data.cat ??= { adminLevel: snapshot.data.cat.adminLevel };
        data.cat.zoneName = zoneName;
    }

    const base = unionOf(mapData);
    if (area && base && area !== base) cutFrom.set(area, base);
    cache.set(key, area);
    if (cache.size > MAX_CACHED_AREAS) {
        cache.delete(cache.keys().next().value!);
    }
    return area;
};

function* combineSteps(
    mapData: MapArea,
    areas: (Area | null)[],
): Steps<Area | null> {
    const base = unionOf(mapData);
    if (base === null || areas.some((area) => area === null)) return null;

    const restricting = (areas as Area[]).filter((area) => area !== base);
    if (restricting.length === 0) return base;
    let left: Area | null;
    if (restricting.every((area) => isCutFrom(area, base))) {
        const [first, ...others] = restricting;
        left = first;
        for (const area of others) {
            left = left && (yield* overlapSteps(left, area));
        }
    } else {
        left = turf.intersect(turf.featureCollection([base, ...restricting]));
    }
    if (left) cutFrom.set(left, base);
    return left;
}

/** Intersection of all areas with `mapData`, or null when nothing is left. */
export const combineAreas = (mapData: MapArea, areas: (Area | null)[]) =>
    atOnce(combineSteps(mapData, areas));

/** Longest stretch of work before the page may react. */
const SLICE_MS = 16;
const pauses = (signal?: AbortSignal) => {
    let start = Date.now();
    return async () => {
        if (Date.now() - start < SLICE_MS) return;
        await breathe(signal);
        start = Date.now();
    };
};

/** The same without holding up the page. */
export const combineSoftly = (
    mapData: MapArea,
    areas: (Area | null)[],
    signal?: AbortSignal,
) => inSteps(combineSteps(mapData, areas), pauses(signal));

/** Everything but this area. */
export const maskOf = (area: Area) =>
    cutFrom.has(area) ? quickMask(area) : holedMask(area);

/** What of `area` is not in `other`, without holding up the page. */
export const without = async (
    area: Area,
    other: Area,
    signal?: AbortSignal,
): Promise<Area | null> =>
    cutFrom.has(area) && cutFrom.has(other)
        ? inSteps(overlapSteps(area, quickMask(other)), pauses(signal))
        : turf.difference(turf.featureCollection([area, other]));
