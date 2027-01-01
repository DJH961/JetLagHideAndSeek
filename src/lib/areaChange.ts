/**
 * Choosing another game area: the new one is loaded first, and then everything
 * changes at once. If it cannot be loaded, the old one stays as it is.
 */
import { persistentAtom } from "@nanostores/persistent";
import * as turf from "@turf/turf";
import { atom } from "nanostores";

import { areaLabel } from "@/lib/areas";
import {
    additionalMapGeoLocations,
    displayHidingZonesOptions,
    disregardedStations,
    mapGeoJSON,
    mapGeoLocation,
    polyGeoJSON,
    questions,
    trainStopsFromBefore,
} from "@/lib/context";
import { clearForNewArea, lostWithArea } from "@/lib/game/clearing";
import { asks, gameClock, isLocked } from "@/lib/game/ledger";
import { hider } from "@/lib/hider";
import { currentAreaKey, expandBbox, isUntouchedArea } from "@/lib/prepareArea";
import { stationsForArea } from "@/lib/readyArea";
import {
    applyStations,
    type GameArea,
    readGameArea,
    readStations,
    sameJson,
    type StationSettings,
} from "@/lib/share/mapState";
import { room } from "@/lib/share/roomSession";
import { startWithArea } from "@/lib/startValues";
import { TRAIN_STATIONS, WITH_SMALL_STOPS } from "@/lib/trainStops";
import { determineMapBoundaries } from "@/maps/api";
import type { MapArea } from "@/maps/engine";
import { loadAllStations } from "@/maps/stations";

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

/** What was just chosen, and what one can do about it. */
export interface ChosenArea {
    key: string;
    name: string;
    /** Only the first time an area is chosen on this phone. */
    suggest: boolean;
    /** Those which count; the border is there already. */
    stations: "loading" | "loaded" | "failed";
    undo: (() => void) | null;
}

export const chosenArea = atom<ChosenArea | null>(null);

export const dropChosenArea = () => chosenArea.set(null);

/** Keys of the areas which were chosen before; the name is an older one. */
const suggestedFor = persistentAtom<string[]>("setupCardClosed", [], {
    encode: JSON.stringify,
    decode: JSON.parse,
});

currentAreaKey.listen((key) => {
    // Also when somebody else in the room changes it
    if (chosenArea.get()?.key !== key) dropChosenArea();
});

const hasOwnStations = ({
    useCustomStations,
    customStations,
    disabledStations,
}: StationSettings) =>
    useCustomStations ||
    customStations.length > 0 ||
    disabledStations.length > 0;

/** The map may show the stations too, and then its request serves both. */
const MAP_FIRST_MS = 500;

/** Also without zones on the map, so that nobody waits for them later. */
const loadStations = async (key: string) => {
    await new Promise((resolve) => setTimeout(resolve, MAP_FIRST_MS));
    const current = () => {
        const chosen = chosenArea.get();
        return chosen?.key === key ? chosen : null;
    };
    if (!current()) return;
    const stations = await loadAllStations(undefined, () => {}).then(
        () => "loaded" as const,
        () => "failed" as const,
    );
    const chosen = current();
    if (chosen) chosenArea.set({ ...chosen, stations });
};

/**
 * Remembers the area as it is and changes it. What it says afterwards has an
 * undo when there was more to the old area than one place, and when all of it
 * can come back: not a round, and nothing the others in a room have lost.
 */
export const withUndo = (change: () => void) => {
    const area = readGameArea();
    const stations = readStations();
    const boundary = mapGeoJSON.get();
    const asked = questions.get();
    const ignored = disregardedStations.get();
    const hiding = hider.get();
    const fromBefore = trainStopsFromBefore.get();
    const lost = lostWithArea.get();
    const onlyMine =
        !room.get() &&
        !gameClock.get() &&
        asks.get().every((a) => asked.some((q) => q.key === a.key));
    const matters =
        !isUntouchedArea() &&
        (!!lost ||
            !!area.polygon ||
            area.additionalLocations.length > 0 ||
            hasOwnStations(stations));
    change();
    const takeBackStart = startWithArea();
    // Nobody has chosen the kinds of stations: a new area is a new game
    if (
        fromBefore &&
        sameJson(displayHidingZonesOptions.get(), TRAIN_STATIONS)
    ) {
        displayHidingZonesOptions.set(WITH_SMALL_STOPS);
    }

    const key = currentAreaKey.get();
    const known = suggestedFor.get();
    const undo = () => {
        dropChosenArea();
        if (isLocked.get() || currentAreaKey.get() !== key) return;
        // A question or a round since then belongs to the new area
        if (lostWithArea.get()) return;
        dropAreaChange();
        if (area.location) mapGeoLocation.set(area.location);
        additionalMapGeoLocations.set(area.additionalLocations);
        polyGeoJSON.set(area.polygon as any);
        applyStations(stations);
        trainStopsFromBefore.set(fromBefore);
        mapGeoJSON.set(boundary);
        takeBackStart();
        if (lost) {
            disregardedStations.set(ignored);
            hider.set(hiding);
        }
        questions.set([...asked]);
        areaSwitches.set(areaSwitches.get() + 1);
    };
    chosenArea.set({
        key,
        name: areaTitle(readGameArea()),
        suggest: !known.includes(key),
        stations: "loading",
        undo: matters && (!lost || onlyMine) ? undo : null,
    });
    suggestedFor.set([...known.filter((x) => x !== key), key].slice(-20));
    void loadStations(key);
};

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
export const switchArea = (next: GameArea, boundary: MapArea) =>
    withUndo(() => {
        const stations = stationsAfter(
            polyGeoJSON.get(),
            next.polygon,
            boundary,
        );
        clearForNewArea();
        if (next.location) mapGeoLocation.set(next.location);
        additionalMapGeoLocations.set(next.additionalLocations);
        polyGeoJSON.set(next.polygon as any);
        if (stations) applyStations(stations);
        mapGeoJSON.set(boundary as any);
        questions.set([...questions.get()]);
        areaSwitches.set(areaSwitches.get() + 1);
    });

/** Resolves once the area is in place, or has failed. The latest one wins. */
export const changeArea = async (next: GameArea): Promise<void> => {
    dropAreaChange();
    dropChosenArea();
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
