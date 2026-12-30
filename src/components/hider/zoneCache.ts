/**
 * Remembers which stations are left, so that nothing is worked out again as
 * long as nothing has changed, also after the app was reloaded.
 */
import { persistentAtom } from "@nanostores/persistent";
import { atom } from "nanostores";

import { builtAt } from "@/lib/appUpdate";
import { seekersWhenAsked } from "@/lib/askedNear";
import {
    additionalMapGeoLocations,
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoLocation,
    mergeDuplicates,
    polyGeoJSON,
    questions,
    useCustomStations,
} from "@/lib/context";
import { houseRules } from "@/lib/game/ledger";
import { type MapSnapshot, stringify } from "@/lib/mapController";
import { questionStatus } from "@/lib/questionStatus";
import { zoneRadius } from "@/lib/zoneRadius";
import type { StationCircle, StationPlace } from "@/maps/api";
import type { Question } from "@/maps/schema";

import { circlesOf, isSkipped, sharedGuess } from "./zones";

/** 53 bits, so that two states in one game never share a key. */
const digest = (text: string) => {
    let [a, b] = [0xdeadbeef, 0x41c6ce57];
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        a = Math.imul(a ^ c, 2654435761);
        b = Math.imul(b ^ c, 1597334677);
    }
    a =
        Math.imul(a ^ (a >>> 16), 2246822507) ^
        Math.imul(b ^ (b >>> 13), 3266489909);
    b =
        Math.imul(b ^ (b >>> 16), 2246822507) ^
        Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
};

const answered = (list: Question[]) => list.filter((q) => !isSkipped(q));

/** Everything the list of stations depends on. */
export const zoneKey = (list: Question[] = questions.get()) =>
    digest(
        JSON.stringify([
            // Another version may work it out differently
            builtAt,
            mapGeoLocation.get(),
            additionalMapGeoLocations.get(),
            polyGeoJSON.get(),
            useCustomStations.get(),
            includeDefaultStations.get(),
            customStations.get(),
            displayHidingZonesOptions.get(),
            mergeDuplicates.get(),
            disabledStations.get(),
            hidingRadius.get(),
            hidingRadiusUnits.get(),
            zoneRadius.get(),
            houseRules.get().edge,
            sharedGuess(),
            answered(list).map((q) => [
                stringify([q.key, q.id, q.data]),
                seekersWhenAsked(q),
            ]),
        ]),
    );

/**
 * What the drawing of the map depends on. Not the station settings: the map
 * is not drawn anew for them, so nothing may wait for that.
 */
export const mapKey = (list: Question[] = questions.get()) =>
    digest(
        JSON.stringify([
            mapGeoLocation.get(),
            additionalMapGeoLocations.get(),
            polyGeoJSON.get(),
            answered(list).map((q) => stringify([q.key, q.id, q.data])),
        ]),
    );

/** The state the map shows; `failed` if an answer could not be loaded. */
export const onMap = atom<{ key: string; failed: boolean } | null>(null);
/** Notes what the map shows, unless an answer is still missing on it. */
export const mapDrawn = ({ source: list, loading }: MapSnapshot) => {
    if (answered(list).some((q) => loading.includes(q.key))) return;
    const status = questionStatus.get();
    const next = {
        key: mapKey(list),
        failed: answered(list).some((q) => status[q.key]),
    };
    const { key, failed } = onMap.get() ?? {};
    if (key !== next.key || failed !== next.failed) onMap.set(next);
};

interface Kept {
    key: string;
    /** The id of each station left, and where its locations left are. */
    left: [string, string[]][];
}

/** Not its id: a station keeps its own, whichever location is left. */
const whereIs = (stop: StationPlace) => stop.geometry.coordinates.join();

const kept = persistentAtom<Kept | null>("stationsLeft", null, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

export const keepZones = (key: string, circles: StationCircle[]) =>
    kept.set({
        key,
        left: circles.map(({ properties: x }) => [
            x.properties.id,
            (x.stops ?? [x]).map(whereIs),
        ]),
    });

/** The remembered list; null if there is none for this state. */
export const keptZones = (
    key: string,
    places: StationPlace[],
): StationCircle[] | null => {
    const found = kept.get();
    if (found?.key !== key) return null;
    const left = new Map(found.left.map(([id, stops]) => [id, new Set(stops)]));
    const circles = circlesOf(
        places,
        (place, stop) => !!left.get(place.properties.id)?.has(whereIs(stop)),
    );
    return circles.length === left.size ? circles : null;
};
export const forgetZones = () => kept.set(null);
export const hasKept = (key: string) => kept.get()?.key === key;
