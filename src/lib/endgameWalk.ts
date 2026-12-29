/**
 * Where this phone has been in the zone during the seekers' endgame. It stays
 * on this phone: nothing in here is ever sent to the room.
 */
import { persistentAtom } from "@nanostores/persistent";
import * as turf from "@turf/turf";
import { atom } from "nanostores";

import { followMe } from "@/lib/context";
import { hider } from "@/lib/hider";
import { searchState, stationSearch } from "@/lib/searchStation";
import { roundCount } from "@/lib/share/gameEvents";
import { shareLocation } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";

/** Latitude, longitude, and 1 where the way before it is not known. */
export type Step = [lat: number, lng: number, start?: 1];

interface Fix {
    lat: number;
    lng: number;
    accuracy: number;
    at: number;
}

/** Rougher than this it would not show where one really walked. */
const ROUGH_M = 40;
/** Without a position for longer, the way between is a guess. */
const GAP_MS = 30_000;
const GAP_M = 60;
/** This near, a gap makes no difference. */
const NEAR_M = 20;
const MOST_STEPS = 6000;
/** From an earlier game day. */
const OLD_MS = 12 * 60 * 60 * 1000;

const NOTHING = { at: 0, steps: [] as Step[] };
export const endgameWalk = persistentAtom<{ at: number; steps: Step[] }>(
    "endgameWalk",
    NOTHING,
    { encode: JSON.stringify, decode: JSON.parse },
);
export const showWalk = persistentAtom<boolean>("endgameWalkShown", true, {
    encode: JSON.stringify,
    decode: JSON.parse,
});
export const clearWalk = () => endgameWalk.set(NOTHING);

/** Metres; flat, as it is asked very often and only about one zone. */
const between = (a: Step, b: Step) =>
    Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos((a[0] * Math.PI) / 180)) *
    111_195;
const round = (x: number) => Math.round(x * 1e6) / 1e6;

/** The steps with this position, or the same ones if it adds nothing. */
export const withFix = (
    steps: Step[],
    { lat, lng, accuracy, at }: Fix,
    /** When the last position in the zone came; null after leaving it. */
    seenAt: number | null,
): Step[] => {
    const step: Step = [round(lat), round(lng)];
    const last = steps[steps.length - 1];
    if (last) {
        const metres = between(last, step);
        // Standing still, GPS wanders about
        if (metres < Math.max(4, accuracy / 2)) return steps;
        const unknown =
            seenAt === null || at - seenAt > GAP_MS || metres > GAP_M;
        if (unknown && metres > NEAR_M) step.push(1);
    }
    return [...steps, step].slice(-MOST_STEPS);
};

/** Coming back this close to an earlier place counts as being there again. */
const AGAIN_M = 9;
/** Only after this much of a way, as the last steps are always close. */
const LOOP_M = 35;

/**
 * Cuts the steps so that no part crosses itself: drawn over each other, only
 * the places visited several times get stronger.
 */
export const partsOf = (steps: Step[]): Step[][] => {
    const parts: Step[][] = [];
    let part: Step[] = [];
    /** How far each step is along its part. */
    let along: number[] = [];
    for (const step of steps) {
        const last = part[part.length - 1];
        if (!last || step[2]) {
            parts.push((part = [step]));
            along = [0];
            continue;
        }
        const now = along[along.length - 1] + between(last, step);
        const again = part.some(
            (x, i) => now - along[i] > LOOP_M && between(x, step) < AGAIN_M,
        );
        if (again) {
            parts.push((part = [last, step]));
            along = [0, between(last, step)];
        } else {
            part.push(step);
            along.push(now);
        }
    }
    return parts;
};

/** Whether positions come in. "ask": the browser would ask for permission. */
export const walkState = atom<"off" | "on" | "ask" | "blocked">("off");

let watch: number | null = null;
let seenAt: number | null = null;
let asked = false;

const take = ({ coords }: GeolocationPosition) => {
    walkState.set("on");
    const found = searchState.get();
    if (found?.state !== "ready" || !playing()) return;
    const { latitude: lat, longitude: lng, accuracy } = coords;
    if (accuracy > ROUGH_M) return;
    if (!turf.booleanPointInPolygon([lng, lat], found.zone)) {
        seenAt = null;
        return;
    }
    const at = Date.now();
    const { steps } = endgameWalk.get();
    const next = withFix(steps, { lat, lng, accuracy, at }, seenAt);
    seenAt = at;
    if (next !== steps) endgameWalk.set({ at, steps: next });
};

const playing = () => {
    const search = stationSearch.get();
    return !!search && !search.hider && !hider.get().enabled;
};

const stop = () => {
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = null;
    walkState.set("off");
};

/** Whether watching would make the browser ask, out of nowhere. */
const isAllowed = async () => {
    // In a room the app follows its seekers already
    if (asked || followMe.get() || (room.get() && shareLocation.get())) {
        return true;
    }
    try {
        const { state } = await navigator.permissions.query({
            name: "geolocation",
        });
        return state === "granted";
    } catch {
        return false;
    }
};

const follow = async () => {
    const wanted = () => playing() && !document.hidden;
    if (!wanted() || !navigator.geolocation) {
        stop();
        return;
    }
    if (watch !== null) return;
    const allowed = await isAllowed();
    if (watch !== null || !wanted()) return;
    if (!allowed) {
        walkState.set("ask");
        return;
    }
    watch = navigator.geolocation.watchPosition(
        take,
        (error) => {
            if (error.code !== 1) return;
            stop();
            asked = false;
            walkState.set("blocked");
        },
        { enableHighAccuracy: true },
    );
};

/** From a tap: the browser may ask now. */
export const allowWalk = () => {
    asked = true;
    void follow();
};

let started = false;
export const startEndgameWalk = () => {
    if (started || typeof window === "undefined") return;
    started = true;
    if (Date.now() - endgameWalk.get().at > OLD_MS) clearWalk();
    roundCount.listen(clearWalk);
    stationSearch.listen((next, previous) => {
        if (next?.stationId !== previous?.stationId) seenAt = null;
        void follow();
    });
    [hider, followMe, shareLocation].forEach((store) =>
        (store as { listen: (run: () => void) => () => void }).listen(
            () => void follow(),
        ),
    );
    document.addEventListener("visibilitychange", () => void follow());
    void follow();
};
