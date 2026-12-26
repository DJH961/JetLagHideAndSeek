import { persistentAtom } from "@nanostores/persistent";
import * as turf from "@turf/turf";
import { atom, computed } from "nanostores";

import {
    additionalMapGeoLocations,
    customStations,
    displayHidingZonesOptions,
    includeDefaultStations,
    mapGeoLocation,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import {
    type APILocations,
    determineMapBoundaries,
    LOCATION_FIRST_TAG,
    preparePlaces,
} from "@/maps/api";
import { loadLines } from "@/maps/lines";
import { loadStations } from "@/maps/stations";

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
    progress: string;
    failures?: PrepareFailures;
}

export const preparedArea = persistentAtom<{ key: string; at: number } | null>(
    "preparedArea",
    null,
    { encode: JSON.stringify, decode: JSON.parse },
);

/** Kept outside the component so closing the sidebar doesn't stop a download. */
export const prepareRun = atom<PrepareRun | null>(null);

/** Identifies the game area together with the station settings. */
export const currentAreaKey = computed(
    [
        polyGeoJSON,
        mapGeoLocation,
        additionalMapGeoLocations,
        displayHidingZonesOptions,
        useCustomStations,
        includeDefaultStations,
        customStations,
    ],
    (
        poly,
        location,
        additional,
        options,
        useCustom,
        includeDefault,
        custom,
    ) => {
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
        const stations = {
            types: useCustom && !includeDefault ? [] : [...options].sort(),
            custom: useCustom ? custom.map((s) => [s.id, s.lat, s.lng]) : [],
        };
        return hash(JSON.stringify([area, stations]));
    },
);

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

export const cancelPrepare = () => {
    request?.abort();
    request = null;
    const run = prepareRun.get();
    if (run?.state === "loading") {
        prepareRun.set({ ...run, state: "cancelled", progress: "" });
    }
};

/**
 * Downloads boundary, stations and places for the current game area. With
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

    const report = (progress: string) => {
        if (!signal.aborted) {
            prepareRun.set({ key, state: "loading", progress });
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
            report("Downloading the boundary...");
            try {
                const boundary =
                    polyGeoJSON.get() ??
                    (await determineMapBoundaries({ signal }));
                bbox = turf.bbox(boundary);
            } catch (error) {
                fail("Boundary", error);
                failures.boundary = true;
            }
            signal.throwIfAborted();
        }

        if (!only || only.stations) {
            report("Downloading stations...");
            try {
                const stations = await loadStations(signal);
                // Only groups the list of stations, so it may fail
                await loadLines(stations, signal).catch(() => {});
            } catch (error) {
                fail("Stations", error);
                failures.stations = true;
            }
            signal.throwIfAborted();
        }

        if (types.length > 0) {
            report("Downloading places...");
            if (!bbox) {
                failures.places = types;
            } else {
                try {
                    ({ failed: failures.places } = await preparePlaces(
                        types,
                        expandBbox(bbox, PLACES_MARGIN_KM),
                        {
                            signal,
                            onProgress: (done: number, total: number) =>
                                report(
                                    `Downloading places (${done} of ${total})...`,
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
    if (!failed) preparedArea.set({ key, at: Date.now() });
    prepareRun.set({
        key,
        state: "done",
        progress: "",
        failures: failed ? failures : undefined,
    });
    request = null;
};
