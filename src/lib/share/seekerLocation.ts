/**
 * The seekers' live location, and what a phone tells the room about itself.
 * Positions are never logged or stored; `roomSession.ts` decides when to watch.
 */
import { z } from "zod";

import { gps, noGps } from "@/lib/gps";
import { hider } from "@/lib/hider";

import {
    APP_LEVEL,
    LOCATION_FRESH_MS,
    locationState,
    type Presence,
    shareLocation,
} from "./gameRoom";

export interface Fix {
    lat: number;
    lng: number;
    /** Metres. */
    accuracy: number;
    /** Local clock. */
    at: number;
}

export interface LocationDeps {
    geolocation: () => Geolocation | undefined;
    now: () => number;
}

const defaultDeps: LocationDeps = {
    geolocation: gps,
    now: () => Date.now(),
};

let deps = defaultDeps;

export const setLocationDeps = (overrides: Partial<LocationDeps>) => {
    deps = { ...defaultDeps, ...overrides };
};

const OPTIONS: PositionOptions = { enableHighAccuracy: true };
const POOR_ACCURACY_M = 1000;
/** A phone that lies still may report nothing, yet its position is current. */
const REFRESH_MS = 60_000;

let fix: Fix | null = null;
let watch: {
    geolocation: Geolocation;
    id: number;
    refresh?: ReturnType<typeof setInterval>;
} | null = null;
let listener: () => void = () => {};

export const currentFix = () => fix;

const clearWatch = () => {
    clearInterval(watch?.refresh);
    watch?.geolocation.clearWatch(watch.id);
    watch = null;
};

function startWatch() {
    const geolocation = deps.geolocation();
    if (!geolocation) {
        locationState.set({ state: "failed" });
        return;
    }
    locationState.set(
        fix ? { state: "sharing", at: fix.at } : { state: "waiting" },
    );
    const mine: NonNullable<typeof watch> = { geolocation, id: 0 };
    watch = mine;
    const onFix = ({ coords }: GeolocationPosition) => {
        if (watch !== mine) return;
        const now = deps.now();
        if (
            coords.accuracy > POOR_ACCURACY_M &&
            fix &&
            fix.accuracy <= POOR_ACCURACY_M &&
            now - fix.at < LOCATION_FRESH_MS
        ) {
            return;
        }
        fix = {
            lat: coords.latitude,
            lng: coords.longitude,
            accuracy: coords.accuracy,
            at: now,
        };
        locationState.set({ state: "sharing", at: now });
        listener();
    };
    const onError = (error: GeolocationPositionError) => {
        if (watch !== mine) return;
        if (error.code === 1) {
            fix = null;
            locationState.set({ state: "blocked" });
            listener();
        } else if (!fix || deps.now() - fix.at >= LOCATION_FRESH_MS) {
            locationState.set({ state: "failed" });
        }
    };
    mine.id = geolocation.watchPosition(onFix, onError, OPTIONS);
    mine.refresh = setInterval(() => {
        if (fix && deps.now() - fix.at < REFRESH_MS) return;
        geolocation.getCurrentPosition(onFix, onError, OPTIONS);
    }, REFRESH_MS);
}

/** Another source: what the old one said must not stay, nor be sent. */
noGps.listen(() => {
    fix = null;
    if (!watch) return;
    locationState.set({ state: "waiting" });
    listener();
});

/** Does nothing while already watching. `onChange` follows every new fix. */
export function watchSeekerLocation(onChange: () => void) {
    listener = onChange;
    if (!watch) startWatch();
}

/** Stops watching but keeps the last fix, for a page that is hidden. */
export function pauseSeekerLocation() {
    if (!watch) return;
    clearWatch();
    locationState.set({ state: "waiting" });
}

/** Stops watching and forgets the position. */
export function stopSeekerLocation() {
    clearWatch();
    fix = null;
    if (locationState.get().state !== "off") {
        locationState.set({ state: "off" });
    }
}

/** Call from a tap, so that the browser may ask for permission. */
export function turnOnLocation() {
    if (hider.get().enabled) return;
    shareLocation.set(true);
    if (watch) {
        // Asks again after the permission was changed.
        clearWatch();
        startWatch();
        return;
    }
    deps.geolocation()?.getCurrentPosition(
        () => {},
        (error) => {
            if (error.code === 1) locationState.set({ state: "blocked" });
        },
        OPTIONS,
    );
}

/* Presence */

export const MAX_NAME_LENGTH = 40;

const round = (value: number) => Math.round(value * 1e5) / 1e5;

/**
 * What goes to the room. A hider's never holds a position. `offset` is server
 * minus local time, or null while unknown.
 */
export function buildPresence(
    name: string,
    isHider: boolean,
    sharing: boolean,
    position: Fix | null,
    offset: number | null,
    withoutGps = noGps.get(),
): Presence {
    const presence: Presence = {
        name: name.slice(0, MAX_NAME_LENGTH),
        role: isHider ? "hider" : "seeker",
        app: APP_LEVEL,
        ...(withoutGps && { noGps: true }),
    };
    if (!isHider && sharing && position && offset !== null) {
        presence.location = {
            lat: round(position.lat),
            lng: round(position.lng),
            accuracy: Math.round(position.accuracy),
            at: Math.round(position.at + offset),
        };
    }
    return presence;
}

const locationSchema = z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracy: z.number().min(0),
    at: z.number(),
});

const presenceSchema = z.object({
    name: z.string(),
    role: z.enum(["seeker", "hider"]),
    location: locationSchema.optional().catch(undefined),
    // Versions from before the number
    app: z.number().catch(0),
    noGps: z.boolean().optional().catch(undefined),
});

/** Reads what another phone sent; older versions sent only the name. */
export function parsePresence(value: unknown): Presence {
    if (typeof value === "string") {
        return {
            name: value.slice(0, MAX_NAME_LENGTH),
            role: "seeker",
            app: 0,
        };
    }
    const result = presenceSchema.safeParse(value);
    if (!result.success) return { name: "", role: "seeker" };
    const { name, role, location, app, noGps: hand } = result.data;
    const presence: Presence = {
        name: name.slice(0, MAX_NAME_LENGTH),
        role,
        app,
        ...(hand && { noGps: true }),
    };
    if (role === "seeker" && location) {
        presence.location = location as Presence["location"];
    }
    return presence;
}
