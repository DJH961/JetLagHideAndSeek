/**
 * Choosing another game area: the new one is loaded first, and then everything
 * changes at once. If it cannot be loaded, the old one stays as it is.
 */
import * as turf from "@turf/turf";
import { atom } from "nanostores";

import { areaLabel } from "@/lib/areas";
import {
    additionalMapGeoLocations,
    mapGeoJSON,
    mapGeoLocation,
    polyGeoJSON,
    questions,
} from "@/lib/context";
import { clearForNewArea } from "@/lib/game/clearing";
import { isLocked } from "@/lib/game/ledger";
import { expandBbox } from "@/lib/prepareArea";
import { stationsForArea } from "@/lib/readyArea";
import {
    applyStations,
    type GameArea,
    readGameArea,
    readStations,
    sameJson,
    type StationSettings,
} from "@/lib/share/mapState";
import { determineMapBoundaries } from "@/maps/api";
import type { MapArea } from "@/maps/engine";

/** "Paris and 2 more" for an area of several places. */
export const areaTitle = ({
    location,
    additionalLocations,
    polygon,
}: GameArea): string => {
    if (polygon) return areaLabel(polygon);
    const more = additionalLocations.filter((x) => x.added).length;
    const name = location?.properties.name ?? "Game area";
    return more ? `${name} and ${more} more` : name;
};

export interface AreaChange {
    name: string;
    state: "loading" | "failed";
    next: GameArea;
}

/** The area on its way; null when there is none. */
export const areaChange = atom<AreaChange | null>(null);

/** Raised when the area is another one, for what still shows the old one. */
export const areaSwitches = atom(0);

let request: AbortController | null = null;

export const dropAreaChange = () => {
    request?.abort();
    request = null;
    areaChange.set(null);
};

/** Farther out than this, a list of stations is one for another place. */
const LIST_MARGIN_KM = 5;

/**
 * The station settings for another area, or null when they stay. An imported
 * list without a single station there is switched off, but not deleted.
 */
export const stationsAfter = (
    from: GameArea["polygon"],
    to: GameArea["polygon"],
    boundary: MapArea,
): StationSettings | null => {
    const listed = stationsForArea(from, to);
    const next = listed ?? readStations();
    if (!next.useCustomStations || !next.customStations.length) return listed;
    const [west, south, east, north] = expandBbox(
        turf.bbox(boundary),
        LIST_MARGIN_KM,
    );
    const near = next.customStations.some(
        ({ lat, lng }) =>
            lat >= south && lat <= north && lng >= west && lng <= east,
    );
    return near ? listed : { ...next, useCustomStations: false };
};

/** Puts the area and all which goes with it in place. */
export const switchArea = (next: GameArea, boundary: MapArea) => {
    const stations = stationsAfter(polyGeoJSON.get(), next.polygon, boundary);
    clearForNewArea();
    if (next.location) mapGeoLocation.set(next.location);
    additionalMapGeoLocations.set(next.additionalLocations);
    polyGeoJSON.set(next.polygon as any);
    if (stations) applyStations(stations);
    mapGeoJSON.set(boundary as any);
    questions.set([...questions.get()]);
    areaSwitches.set(areaSwitches.get() + 1);
};

/** Resolves once the area is in place, or has failed. The latest one wins. */
export const changeArea = async (next: GameArea): Promise<void> => {
    dropAreaChange();
    if (next.polygon) {
        switchArea(next, next.polygon as MapArea);
        return;
    }
    const controller = new AbortController();
    request = controller;
    const { signal } = controller;
    const before = readGameArea();
    const change = { name: areaTitle(next), next };
    areaChange.set({ ...change, state: "loading" });
    try {
        const boundary = await determineMapBoundaries(
            // It says itself how far it is
            { signal, priority: "core", quiet: true },
            next,
        );
        if (signal.aborted) return;
        if (turf.coordAll(boundary).length === 0) {
            throw new Error("Empty boundary");
        }
        // Begun or changed by somebody else meanwhile: that counts
        if (isLocked.get() || !sameJson(before, readGameArea())) {
            return dropAreaChange();
        }
        request = null;
        areaChange.set(null);
        switchArea(next, boundary as MapArea);
    } catch (error) {
        if (signal.aborted) return;
        console.log(error);
        areaChange.set({ ...change, state: "failed" });
    }
};

export const retryAreaChange = () => {
    const change = areaChange.get();
    if (change) void changeArea(change.next);
};
