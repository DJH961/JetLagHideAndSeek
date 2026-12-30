/**
 * What a hider is reminded of: a station in time, to be in its zone, and to
 * stay at the spot in the endgame. All of it is worked out and stays on this
 * phone. `Reminders.tsx` shows one at a time.
 */
import { atom, computed, onMount } from "nanostores";

import { panel } from "@/lib/appearance";
import {
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoLocation,
    mergeDuplicates,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import { noGps } from "@/lib/gps";
import {
    hider,
    type HiderState,
    hidesLocation,
    runningEndgame,
} from "@/lib/hider";
import {
    awayFromSpot,
    awayFromZone,
    gpsView,
    metres,
    metresOutsideZone,
    placeNow,
    SEEN_MS,
    type SpotDoubt,
    spotDoubt,
    spotHeld,
    warningKey,
    whereSeen,
} from "@/lib/hiderController";
import { zoneRadius } from "@/lib/zoneRadius";
import type { StationPlace } from "@/maps/api";
import { extractStationName } from "@/maps/geo-utils";
import { loadStations } from "@/maps/stations";

import {
    hideEnd,
    hideEndNow,
    type StationReminder,
    stationReminder,
    stepsFor,
} from "./hideDeadline";
import { gameClock, gameNow, second } from "./ledger";

/* The stations around */

export interface NearStation {
    place: StationPlace;
    name: string;
    metres: number;
}

export interface NearbyStations {
    /** At most three, nearest first; empty without a position or a list. */
    stations: NearStation[];
    /** "no-place": GPS has not said where I am. */
    state: "loading" | "ready" | "no-place" | "failed";
}

const MOST = 3;

/** Metres to the nearest location of each, as the crow flies. */
export const nearestOf = (
    places: StationPlace[],
    me: { lat: number; lng: number },
): NearStation[] =>
    places
        .map((place) => ({
            place,
            name: extractStationName(place) || "Unnamed stop",
            metres: Math.min(
                ...(place.stops ?? [place]).map(({ geometry }) => {
                    const [lng, lat] = geometry.coordinates;
                    return metres(me, { lat, lng });
                }),
            ),
        }))
        .sort((a, b) => a.metres - b.metres)
        .slice(0, MOST);

const allStations = atom<StationPlace[] | "loading" | "failed">("loading");

/** Loads the list again, as after no connection. */
export const loadNearby = () => {
    loading?.abort();
    const mine = (loading = new AbortController());
    allStations.set("loading");
    loadStations(mine.signal)
        .then((all) => !mine.signal.aborted && allStations.set(all))
        .catch(() => !mine.signal.aborted && allStations.set("failed"));
};
let loading: AbortController | undefined;

onMount(allStations, () => {
    loadNearby();
    const stops = [
        customStations,
        disabledStations,
        displayHidingZonesOptions,
        includeDefaultStations,
        mapGeoLocation,
        mergeDuplicates,
        polyGeoJSON,
        useCustomStations,
    ].map((store) =>
        (store as { listen: (run: () => void) => () => void }).listen(
            loadNearby,
        ),
    );
    return () => {
        loading?.abort();
        stops.forEach((stop) => stop());
    };
});

/** The nearest stations of the game. Loads them once somebody looks. */
export const nearbyStations = computed(
    [allStations, whereSeen, hidesLocation],
    (all, me, hidden): NearbyStations => {
        if (typeof all === "string") return { stations: [], state: all };
        if (!me || hidden) return { stations: [], state: "no-place" };
        return { stations: nearestOf(all, me), state: "ready" };
    },
);

/* In the zone when the time is up */

export type ZoneReminder =
    /** GPS says so; metres to the border. */
    | { state: "outside"; metres: number; left: number }
    /** Played without GPS: the spot is missing, or outside of the zone. */
    | { state: "spot"; left: number }
    /** GPS cannot tell, so the hider has to. */
    | { state: "ask"; left: number };

const isOutside = (state: HiderState) =>
    metresOutsideZone(state, zoneRadius.get(), hidingRadiusUnits.get()) > 0;

/** How long GPS may take to tell. */
const FIND_MS = 20_000;
let blindSince: number | null = null;

/**
 * For a hider with a station, from 5 min before the end on. After it, being
 * outside is what `awayFromZone` and `awayWarning` are for; this only asks on
 * where nobody knows yet.
 */
export const zoneReminder = computed(
    [
        hider,
        hideEndNow,
        whereSeen,
        placeNow,
        gpsView,
        zoneRadius,
        noGps,
        second,
    ],
    (state, end, seen, place, gps, radius, without): ZoneReminder | null => {
        const { enabled, station, zoneConfirmed, gpsWrong } = state;
        if (!enabled || !station || !end || !(radius > 0)) return null;
        if (end.left > stepsFor(end.total).popup) {
            blindSince = null;
            return null;
        }
        const left = Math.max(0, end.left);
        if (without) {
            return left > 0 && (!state.spot || isOutside(state))
                ? { state: "spot", left }
                : null;
        }
        const now = Date.now();
        if (seen && now - seen.at < SEEN_MS && place?.state) {
            blindSince = null;
            return place.state === "out" && left > 0
                ? { state: "outside", metres: Math.round(place.gap), left }
                : null;
        }
        if (zoneConfirmed === end.key || gpsWrong) return null;
        blindSince ??= now;
        const looking = gps.state === "searching" || gps.state === "good";
        if (looking && now - blindSince < FIND_MS) return null;
        return { state: "ask", left };
    },
);

/** "I am in my zone": for this end of the time. GPS may still say otherwise. */
export const confirmInZone = () => {
    const end = hideEnd(gameClock.get(), gameNow());
    if (end) hider.set({ ...hider.get(), zoneConfirmed: end.key });
};

/* One at a time */

export type Reminder =
    | { kind: "left-spot"; metres: number }
    | { kind: "left-zone"; metres: number }
    | { kind: "spot-doubt"; why: SpotDoubt }
    | { kind: "spot-locked" }
    | ({ kind: "station" } & StationReminder)
    | ({ kind: "zone" } & ZoneReminder);

/** Being outside at 0:00 needs a pop-up; later on, the line on top will do. */
const AT_THE_END_MS = 3 * 60_000;

/** Names what a reminder is about, so that it comes up once for each. */
const about = (kind: Reminder["kind"]) =>
    kind === "spot-doubt" || kind === "left-spot"
        ? warningKey("spot")
        : warningKey("zone");

/** Puts away the reminder which is shown, such as with "I go back". */
export const closeReminder = (kind: Reminder["kind"]) => {
    const state = hider.get();
    const warned = { ...state.warned, [`pop-${kind}`]: about(kind) };
    hider.set({ ...state, warned });
};

/**
 * The one which is on the screen. It stays the very same until it is answered,
 * whatever GPS says next, so that nothing moves or goes away under a finger.
 */
let kept: { due: Reminder; about: string; station: string } | null = null;
const KEEPS: Reminder["kind"][] = ["left-spot", "left-zone", "zone"];

/**
 * The one pop-up which is due: first what the seekers may be told of. Nothing
 * while the location is hidden for a screenshot.
 */
export const reminder = computed(
    [
        hider,
        hidesLocation,
        awayFromSpot,
        awayFromZone,
        spotDoubt,
        spotHeld,
        stationReminder,
        zoneReminder,
        hideEndNow,
    ],
    (
        state,
        hidden,
        fromSpot,
        fromZone,
        doubt,
        held,
        station,
        zone,
        end,
    ): Reminder | null => {
        const open = (kind: Reminder["kind"]) =>
            state.warned?.[`pop-${kind}`] !== about(kind);
        const place = state.station?.id ?? "";
        const next = (): Reminder | null => {
            if (!state.enabled || hidden) return null;
            const mine =
                kept &&
                !state.gpsWrong &&
                kept.station === place &&
                kept.about === about(kept.due.kind) &&
                open(kept.due.kind)
                    ? kept.due
                    : null;
            // A question gives way to anything else, and the hiding time ends
            const asks =
                mine?.kind === "zone" &&
                mine.state === "ask" &&
                state.zoneConfirmed !== end?.key;
            const over = mine?.kind === "zone" && !(end && end.left > 0);
            // Without GPS it goes once the spot is set
            const set = mine?.kind === "zone" && mine.state === "spot" && !zone;
            if (
                mine &&
                !over &&
                !set &&
                !("state" in mine && mine.state === "ask")
            ) {
                return mine;
            }
            const span = runningEndgame(state);
            if (fromSpot > 0 && open("left-spot")) {
                return { kind: "left-spot", metres: fromSpot };
            }
            if (
                fromZone > 0 &&
                open("left-zone") &&
                !!end &&
                end.left > -AT_THE_END_MS
            ) {
                return { kind: "left-zone", metres: fromZone };
            }
            // Without a clock nothing is fixed, and one started by hand is no news
            if (doubt && (span?.by === "auto" || gameClock.get())) {
                if (open("spot-doubt")) {
                    return { kind: "spot-doubt", why: doubt };
                }
            } else if (span && held && state.endgameSeen !== span.from) {
                return { kind: "spot-locked" };
            }
            if (station && station.stage !== "soon") {
                return { kind: "station", ...station };
            }
            if (asks) return mine;
            return zone && open("zone") ? { kind: "zone", ...zone } : null;
        };
        const due = next();
        kept =
            due && KEEPS.includes(due.kind)
                ? { due, about: about(due.kind), station: place }
                : null;
        return due;
    },
);

/** For "Show on map" and the like: nothing covers it. */
export const toMap = () => panel.set("map");
