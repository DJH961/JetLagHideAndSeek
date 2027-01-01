/**
 * What a game in a new area starts with: game size, hiding radius and hiding
 * time. They are set without a question and can be changed like before. Until
 * somebody does, they follow the stations which are chosen.
 */
import { persistentAtom } from "@nanostores/persistent";
import * as turf from "@turf/turf";

import { applyGameSize } from "@/lib/applyEdition";
import { type AreaPack, readyPackOf } from "@/lib/areas";
import {
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoJSON,
    mergeDuplicates,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import { type Distance, edition, type GameSize, gameSize } from "@/lib/edition";
import { writePlan } from "@/lib/game/flow";
import { gameClock, isLocked, roundPlan } from "@/lib/game/ledger";
import { currentAreaKey } from "@/lib/prepareArea";
import { sameJson } from "@/lib/share/mapState";
import { loadStations } from "@/maps/stations";

/* The rulebook names examples. Small: Lower Manhattan, Winston-Salem (345
   km²). Medium: New York, Hong Kong, Greater London (1,570 km²). Large:
   Switzerland (41,300 km²), Japan. Between them the stations decide. */
const SMALL_KM2 = 150;
const MEDIUM_KM2 = 500;
const REGION_KM2 = 3000;
const LARGE_KM2 = 8000;
const CITY_STATIONS = 100;
const REGION_STATIONS = 150;

/** To choose from: half the usual zone, for dense areas, and the two sizes. */
export const RADIUS_CHOICES: Record<"metric" | "imperial", Distance[]> = {
    metric: [
        { value: 250, unit: "meters" },
        { value: 500, unit: "meters" },
        { value: 1, unit: "kilometers" },
    ],
    imperial: [
        { value: 0.125, unit: "miles" },
        { value: 0.25, unit: "miles" },
        { value: 0.5, unit: "miles" },
    ],
};

/** Two stations in each km² are more than one other in every 500 m zone. */
const DENSE_PER_KM2 = 2;
const DENSE_RADIUS = {
    metric: RADIUS_CHOICES.metric[0],
    imperial: RADIUS_CHOICES.imperial[0],
};

export interface Start {
    size: GameSize;
    /** A small area full of stations: half the usual zone. */
    dense: boolean;
    /** 0: as in the rulebook for the size. */
    minutes: number;
}

/** Whether the number of stations can change what is suggested. */
export const needsStations = (km2: number) =>
    km2 < MEDIUM_KM2 || (km2 >= REGION_KM2 && km2 < LARGE_KM2);

/** Mostly by how large the area is; `stations` is null while unknown. */
export const suggestStart = (km2: number, stations: number | null): Start => {
    const count = stations ?? 0;
    const size =
        km2 < SMALL_KM2
            ? "small"
            : km2 < MEDIUM_KM2
              ? count >= CITY_STATIONS
                  ? "medium"
                  : "small"
              : km2 < REGION_KM2
                ? "medium"
                : km2 < LARGE_KM2
                  ? count >= REGION_STATIONS
                      ? "large"
                      : "medium"
                  : "large";
    return {
        size,
        dense: km2 < MEDIUM_KM2 && count / km2 >= DENSE_PER_KM2,
        minutes: 0,
    };
};

/** What a ready-made area says itself. */
const startOf = (pack: AreaPack | undefined): Start | null =>
    pack?.ready?.start
        ? {
              size: pack.ready.start.size,
              dense: false,
              minutes: pack.ready.start.minutes ?? 0,
          }
        : null;

const valuesNow = () => ({
    size: gameSize.get(),
    radius: hidingRadius.get(),
    unit: hidingRadiusUnits.get(),
    minutes: roundPlan.get()?.minutes ?? 0,
});
type Values = ReturnType<typeof valuesNow>;

interface Suggested {
    area: string;
    start: Start;
    values: Values;
    km2: number;
    stations: number | null;
}

/** What was set by itself on this phone, for the area it was set for. */
export const suggested = persistentAtom<Suggested | null>("startValues", null, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

/** Nobody has changed anything since. */
export const isAsSuggested = () => {
    const last = suggested.get();
    return (
        !!last &&
        last.area === currentAreaKey.get() &&
        sameJson(last.values, valuesNow())
    );
};

const isPlaying = () => isLocked.get() || !!gameClock.get();

const setMinutes = (minutes: number) => {
    if ((roundPlan.get()?.minutes ?? 0) !== minutes) writePlan({ minutes });
};

const apply = (start: Start, km2: number, stations: number | null) => {
    applyGameSize(start.size);
    if (start.dense) {
        const { value, unit } = DENSE_RADIUS[edition.get() ?? "metric"];
        hidingRadius.set(value);
        hidingRadiusUnits.set(unit);
    }
    setMinutes(start.minutes);
    suggested.set({
        area: currentAreaKey.get(),
        start,
        values: valuesNow(),
        km2,
        stations,
    });
};

const areaKm2 = () => {
    const area = polyGeoJSON.get() ?? mapGeoJSON.get();
    return area ? turf.area(area as any) / 1e6 : 0;
};

let counting: AbortController | null = null;

/** Counts the stations if they matter; an edit made meanwhile stays. */
const followStations = async () => {
    counting?.abort();
    counting = null;
    const last = suggested.get();
    if (!last || isPlaying() || !isAsSuggested()) return;
    if (startOf(readyPackOf(polyGeoJSON.get()))) return;
    if (!needsStations(last.km2)) return;
    const controller = new AbortController();
    counting = controller;
    const stations = await loadStations(controller.signal).catch(() => null);
    if (controller.signal.aborted || !stations) return;
    counting = null;
    if (isPlaying() || !isAsSuggested()) return;
    apply(suggestStart(last.km2, stations.length), last.km2, stations.length);
};

/** For an area just chosen here. Returns how to take it back. */
export const startWithArea = () => {
    const before = valuesNow();
    const last = suggested.get();
    const km2 = areaKm2();
    if (!km2 || isPlaying()) return () => {};
    apply(
        startOf(readyPackOf(polyGeoJSON.get())) ?? suggestStart(km2, null),
        km2,
        null,
    );
    return () => {
        gameSize.set(before.size);
        hidingRadius.set(before.radius);
        hidingRadiusUnits.set(before.unit);
        setMinutes(before.minutes);
        suggested.set(last);
    };
};

/**
 * Another size by hand. A hiding time which came with the area goes with it,
 * one which was typed stays.
 */
export const chooseSize = (size: GameSize) => {
    applyGameSize(size);
    const last = suggested.get();
    if (!last?.start.minutes || last.area !== currentAreaKey.get()) return;
    const minutes = roundPlan.get()?.minutes ?? 0;
    if (minutes !== 0 && minutes !== last.start.minutes) return;
    setMinutes(size === last.start.size ? last.start.minutes : 0);
};

/** The map asks for the stations first, and then both share its request. */
const SETTLE_MS = 800;

/** Returns how to stop. */
export const followStartValues = () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
        clearTimeout(timer);
        if (isAsSuggested()) timer = setTimeout(followStations, SETTLE_MS);
    };
    const stops = [
        currentAreaKey,
        displayHidingZonesOptions,
        useCustomStations,
        includeDefaultStations,
        customStations,
        disabledStations,
        mergeDuplicates,
        suggested,
    ].map((store) =>
        (store as typeof suggested).listen((value) => {
            // Its own count is no reason to count again
            if (store === suggested && value?.stations !== null) return;
            later();
        }),
    );
    // The other edition has other radiuses
    stops.push(
        edition.listen(() => {
            const last = suggested.get();
            if (!last || isPlaying() || !isAsSuggested()) return;
            queueMicrotask(() => {
                // Not when it came from somebody else with a size of theirs
                if (gameSize.get() !== last.start.size) return;
                apply(last.start, last.km2, last.stations);
            });
        }),
    );
    return () => {
        clearTimeout(timer);
        counting?.abort();
        stops.forEach((stop) => stop());
    };
};
