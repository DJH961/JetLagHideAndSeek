/**
 * The way to a hiding station, step by step. Kept outside React, so that a
 * closed panel or another tab neither loses a step nor leaves half of it
 * behind. Nothing here counts until `chooseStop`.
 */
import { atom } from "nanostores";

import { panel, panelSize } from "@/lib/appearance";
import { hider, type HiderState, hidesLocation } from "@/lib/hider";
import { setStation, whereSeen, zoneState } from "@/lib/hiderController";
import { roundCount } from "@/lib/share/gameEvents";
import { POOR_M } from "@/lib/spotGps";
import type { StationPlace } from "@/maps/api";

import {
    cancelPick,
    currentPosition,
    nearestStation,
    pickOnMap,
    stationOf,
    stopsOf,
} from "./useStationList";

type Station = NonNullable<HiderState["station"]>;

export interface Choice {
    name: string;
    stops: Station[];
    /** The stop closest to the hider, or to where they tapped. */
    nearest?: string;
    tapped?: boolean;
}

export interface Choosing {
    /** Looking for another station than the one which counts. */
    changing: boolean;
    search: string;
    /** A station of which the exact stop is still open. */
    choice: Choice | null;
    /** A position waiting for the station list to arrive. */
    near: { lat: number; lng: number; tapped?: boolean } | null;
    /** Waiting for GPS. */
    finding: boolean;
    problem: string | null;
}

const IDLE: Choosing = {
    changing: false,
    search: "",
    choice: null,
    near: null,
    finding: false,
    problem: null,
};

export const choosing = atom<Choosing>(IDLE);

/** Since when a spot is wanted after choosing a station; null for later. */
export const spotWanted = atom<number | null>(0);

/** GPS answers late: only the latest step may still use it. */
let step = 0;

const next = (patch: Partial<Choosing>) => {
    step++;
    cancelPick();
    choosing.set({
        ...choosing.get(),
        near: null,
        finding: false,
        problem: null,
        ...patch,
    });
};

/** Forgets every open step; the station which counts stays. */
export const stopChoosing = () => {
    step++;
    cancelPick();
    if (choosing.get() !== IDLE) choosing.set(IDLE);
};

export const chooseStop = (stop: Station) => {
    // The field goes away while in use, which would keep the sheet at its size
    // for typing
    if (typeof document !== "undefined") {
        (document.activeElement as HTMLElement | null)?.blur();
    }
    stopChoosing();
    if (setStation(stop)) spotWanted.set(Date.now());
};

/** By letter, on the button and on the map alike; the nearest one first. */
export const letteredStops = ({ stops, nearest }: Choice) =>
    [...stops]
        .sort((a, b) => Number(b.id === nearest) - Number(a.id === nearest))
        .map((stop, i) => ({
            stop,
            letter:
                (i < 26 ? "" : String.fromCharCode(64 + Math.floor(i / 26))) +
                String.fromCharCode(65 + (i % 26)),
            nearest: stop.id === nearest,
        }));

/** Tapped on the map: agreed only once, so then the button confirms it. */
export const pickStop = (stop: Station) => {
    const { choice } = choosing.get();
    if (zoneState.get() !== "agreed" || !choice) return chooseStop(stop);
    next({ choice: { ...choice, nearest: stop.id, tapped: true } });
};

export const choose = (wanted: Choice) => {
    // Agreed only once, so a wrong tap must not use it up
    if (wanted.stops.length > 1 || zoneState.get() === "agreed") {
        next({ choice: wanted, search: "" });
    } else chooseStop(wanted.stops[0]);
};

export const startChange = (search: string) => next({ changing: true, search });
export const setSearch = (search: string) =>
    choosing.set({ ...choosing.get(), search });
/** From the exact stops back to the stations. */
export const back = () => next({ choice: null });

/** A position this old is still good enough to find the nearest station. */
const SEEN_NOW_MS = 30_000;

export const findNearest = async () => {
    next({ finding: true });
    const mine = step;
    try {
        // GPS may run already, for the reminders
        const seen = whereSeen.get();
        const fresh =
            seen &&
            seen.accuracy <= POOR_M &&
            Date.now() - seen.at < SEEN_NOW_MS;
        const near = fresh
            ? { lat: seen.lat, lng: seen.lng }
            : await currentPosition();
        if (mine === step) next({ near });
    } catch (e) {
        if (mine === step) next({ problem: (e as Error).message });
    }
};

const showPanel = () => {
    panelSize.set("half");
    panel.set("hider");
};

export const tapStation = () => {
    next({});
    pickOnMap(
        choosing.get().choice
            ? "Tap the exact stop"
            : "Tap the stop where you arrived",
        (lat, lng) => {
            next({ near: { lat, lng, tapped: true } });
            showPanel();
        },
    );
};

/** For a station looked at on the map. */
export const hideAt = (place: StationPlace) => {
    showPanel();
    choose({ name: stationOf(place).name, stops: stopsOf(place) });
};

/** Goes on once the stations are there, or are others than before. */
export const settle = (stations: StationPlace[]) => {
    const { near, choice } = choosing.get();
    if (near) {
        const found = nearestStation(stations, near);
        const place = stations.find((p) =>
            stopsOf(p).some((stop) => stop.id === found?.id),
        );
        if (!found || !place) {
            next({
                choice: null,
                problem: "No stations found. Check the types under Stations.",
            });
            return;
        }
        // The second tap says which one exactly
        if (
            near.tapped &&
            choice?.stops.some((stop) => stop.id === found.id) &&
            zoneState.get() !== "agreed"
        ) {
            chooseStop(found);
            return;
        }
        choose({
            name: stationOf(place).name,
            stops: stopsOf(place),
            nearest: found.id,
            tapped: near.tapped,
        });
        return;
    }
    if (!choice) return;
    const known = new Set(stations.flatMap(stopsOf).map((stop) => stop.id));
    if (choice.stops.every((stop) => known.has(stop.id))) return;
    next({ choice: null, problem: "The stations changed. Choose again." });
};

// However the station was set, open steps are about the one before
hider.listen((now, before) => {
    if (now.station !== before?.station || now.enabled !== before?.enabled) {
        stopChoosing();
    }
});
// The stops to choose from lie around the hider
hidesLocation.listen(stopChoosing);
roundCount.listen(stopChoosing);
