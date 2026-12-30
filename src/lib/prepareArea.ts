import { persistentAtom } from "@nanostores/persistent";
import * as turf from "@turf/turf";
import { atom, computed } from "nanostores";

import {
    additionalMapGeoLocations,
    includeDefaultStations,
    mapGeoLocation,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import {
    type APILocations,
    CacheType,
    determineMapBoundaries,
    LOCATION_FIRST_TAG,
    type PreparedItem,
    preparePlaces,
    registerPreparedPlaces,
    storeOverpass,
} from "@/maps/api";
import { hasRuntimeError } from "@/maps/api/request";
import { prepareLines, storeStopOrders } from "@/maps/lines";
import { loadAllStations, loadStationSuperset } from "@/maps/stations";

import { loadAhead } from "./warmUp";

export type { PreparedItem };

/** How far outside the game area places can still matter. */
export const PLACES_MARGIN_KM = 30;

export interface PrepareFailures {
    boundary: boolean;
    stations: boolean;
    places: APILocations[];
    messages: string[];
}

export interface PrepareRun {
    key: string;
    state: "loading" | "done" | "cancelled";
    /** What is loaded right now, such as "stations". */
    progress: string;
    percent: number;
    failures?: PrepareFailures;
}

export const preparedArea = persistentAtom<{ key: string; at: number } | null>(
    "preparedArea",
    null,
    { encode: JSON.stringify, decode: JSON.parse },
);

/** Kept outside the component so closing the sidebar doesn't stop a download. */
export const prepareRun = atom<PrepareRun | null>(null);

/**
 * Identifies the game area. Station settings don't matter, as all types are
 * downloaded.
 */
export const currentAreaKey = computed(
    [polyGeoJSON, mapGeoLocation, additionalMapGeoLocations],
    (poly, location, additional) => {
        const osmId = (l: typeof location) =>
            `${l.properties.osm_type}${l.properties.osm_id}`;
        const area = poly
            ? poly.features.map((f) => f.geometry.coordinates)
            : [
                  osmId(location),
                  ...additional.map(
                      (x) => `${x.added ? "+" : "-"}${osmId(x.location)}`,
                  ),
              ];
        // Areas prepared by the former version lack the stations of all types
        return `v2:${hash(JSON.stringify(area))}`;
    },
);

/** New York, the area before anything was chosen. */
const DEFAULT_OSM_ID = 175905;

export const isUntouchedArea = (): boolean =>
    !polyGeoJSON.get() &&
    mapGeoLocation.get().properties.osm_id === DEFAULT_OSM_ID &&
    additionalMapGeoLocations.get().length === 0;

export interface PreparedData {
    key: string;
    items: PreparedItem[];
}

/** The data of the last complete preparation in this session, or null. */
export const preparedData = atom<PreparedData | null>(null);

/**
 * The area whose water, heights, land or metro lines are not all here. It is
 * prepared all the same: `warmUp.ts` tries again, and so does each question.
 */
export const missingAhead = atom<string | null>(null);

/** Keys of the areas whose stations have been chosen. */
export const stationsChosen = persistentAtom<string[]>("stationsChosen", [], {
    encode: JSON.stringify,
    decode: JSON.parse,
});

export const markStationsChosen = () => {
    const key = currentAreaKey.get();
    const others = stationsChosen.get().filter((x) => x !== key);
    stationsChosen.set([...others, key].slice(-20));
};

const MAX_ITEMS = 200;
const MAX_QUERY_LENGTH = 2_000_000;
const MAX_TEXT_LENGTH = 50_000_000;

const importItem = async (item: any) => {
    const { query, cacheType, fixedHost, text } = item ?? {};
    if (
        typeof query !== "string" ||
        query.length > MAX_QUERY_LENGTH ||
        typeof text !== "string" ||
        text.length > MAX_TEXT_LENGTH ||
        typeof fixedHost !== "boolean" ||
        !Object.values(CacheType).includes(cacheType)
    ) {
        return false;
    }
    const data = JSON.parse(text);
    if (!Array.isArray(data?.elements) || hasRuntimeError(data)) return false;
    // The address is always built here, so it can only be an Overpass host
    if (!(await storeOverpass(query, cacheType, text, fixedHost))) return false;
    if (fixedHost && cacheType === CacheType.PERMANENT_CACHE) {
        await registerPreparedPlaces(query);
    }
    if (cacheType === CacheType.CACHE) {
        await storeStopOrders(query, data.elements);
    }
    return true;
};

/** Checks and puts items into this phone's caches. Returns how many were usable. */
export const importPrepared = async (items: unknown): Promise<number> => {
    if (!Array.isArray(items)) return 0;
    let usable = 0;
    for (const item of items.slice(0, MAX_ITEMS)) {
        try {
            if (await importItem(item)) usable++;
        } catch {
            // Unreadable; this phone downloads it itself
        }
    }
    return usable;
};

function hash(text: string) {
    let value = 5381;
    for (let i = 0; i < text.length; i++) {
        value = ((value << 5) + value + text.charCodeAt(i)) | 0;
    }
    return `${text.length}:${value >>> 0}`;
}

/** Grows a [west, south, east, north] box by `km` on every side. */
export const expandBbox = (
    [west, south, east, north]: number[],
    km: number,
): [number, number, number, number] => {
    const dLat = turf.lengthToDegrees(km, "kilometers");
    const newSouth = Math.max(south - dLat, -90);
    const newNorth = Math.min(north + dLat, 90);
    const widest = Math.max(Math.abs(newSouth), Math.abs(newNorth));
    const dLng = dLat / Math.max(Math.cos((widest * Math.PI) / 180), 0.01);
    return [
        Math.max(west - dLng, -180),
        newSouth,
        Math.min(east + dLng, 180),
        newNorth,
    ];
};

let request: AbortController | null = null;
/** What the current preparation has used, kept for retries of the same area. */
let collected: { key: string; items: Map<string, PreparedItem> } | null = null;

export const cancelPrepare = () => {
    request?.abort();
    request = null;
    const run = prepareRun.get();
    if (run?.state === "loading") {
        prepareRun.set({ ...run, state: "cancelled", progress: "" });
    }
};

// The rest would be loaded for the new area, and mixed with the old one
currentAreaKey.listen((key) => {
    const run = prepareRun.get();
    if (run?.state === "loading" && run.key !== key) cancelPrepare();
});

/**
 * Downloads boundary, stations, lines and places for the current game area. With
 * `only`, just the parts that failed before are downloaded again.
 */
export const prepareArea = async (only?: PrepareFailures) => {
    cancelPrepare();
    const controller = new AbortController();
    request = controller;
    const { signal } = controller;

    const key = currentAreaKey.get();
    const allTypes = Object.keys(LOCATION_FIRST_TAG) as APILocations[];
    const types = only && !only.boundary ? only.places : allTypes;
    const failures: PrepareFailures = {
        boundary: false,
        stations: false,
        places: [],
        messages: [],
    };

    if (!only || collected?.key !== key) {
        collected = { key, items: new Map() };
    }
    const { items } = collected;
    // Handed down explicitly: other queries contain where players are
    const onData = (item: PreparedItem) =>
        items.set(`${item.cacheType} ${item.query}`, item);

    const report = (progress: string, percent: number) => {
        if (!signal.aborted) {
            prepareRun.set({ key, state: "loading", progress, percent });
        }
    };
    const fail = (what: string, error: unknown) => {
        signal.throwIfAborted();
        failures.messages.push(
            `${what}: ${error instanceof Error ? error.message : String(error)}`,
        );
    };

    try {
        // The places box needs the boundary; it is cached after the first time
        let bbox: number[] | undefined;
        if (!only || only.boundary || only.places.length > 0) {
            report("border", 0);
            try {
                const boundary =
                    polyGeoJSON.get() ??
                    (await determineMapBoundaries({ signal, onData }));
                bbox = turf.bbox(boundary);
            } catch (error) {
                fail("Boundary", error);
                failures.boundary = true;
            }
            signal.throwIfAborted();
        }

        if (bbox && (!only || only.boundary)) {
            report("water, heights and metro lines", 10);
            // They say so themselves when they cannot load it
            const complete = await loadAhead(bbox, { signal, onData });
            missingAhead.set(complete ? null : key);
        }

        if (!only || only.stations) {
            report("stations", 30);
            try {
                // All types may be too much at once; then the chosen ones do
                // A list of its own needs none of them
                if (!useCustomStations.get() || includeDefaultStations.get()) {
                    await loadStationSuperset(signal, onData).catch(() =>
                        signal.throwIfAborted(),
                    );
                }
                const stations = await loadAllStations(signal, onData);
                report("lines", 50);
                // Only groups the list of stations, so it may fail
                await prepareLines(stations, signal, onData).catch(() => {});
            } catch (error) {
                fail("Stations", error);
                failures.stations = true;
            }
            signal.throwIfAborted();
        }

        if (types.length > 0) {
            report("places", 60);
            if (!bbox) {
                failures.places = types;
            } else {
                try {
                    ({ failed: failures.places } = await preparePlaces(
                        types,
                        expandBbox(bbox, PLACES_MARGIN_KM),
                        {
                            signal,
                            onData,
                            onProgress: (done: number, total: number) =>
                                report(
                                    "places",
                                    60 + Math.floor((39 * done) / (total || 1)),
                                ),
                        },
                    ));
                    if (failures.places.length > 0) {
                        failures.messages.push(
                            `Places not downloaded: ${failures.places.join(", ").replaceAll("_", " ")}`,
                        );
                    }
                } catch (error) {
                    fail("Places", error);
                    failures.places = types;
                }
                signal.throwIfAborted();
            }
        }
    } catch (error) {
        if (signal.aborted) return;
        fail("Download", error);
        failures.stations = true;
    }

    const failed =
        failures.boundary || failures.stations || failures.places.length > 0;
    if (!failed) {
        // After a change of area midway the items would be a mixture
        if (currentAreaKey.get() === key) {
            preparedData.set({ key, items: [...items.values()] });
        }
        preparedArea.set({ key, at: Date.now() });
    }
    prepareRun.set({
        key,
        state: "done",
        progress: "",
        percent: 100,
        failures: failed ? failures : undefined,
    });
    request = null;
};
