/**
 * Curses about where the seekers are. All of it stays on their phones: where
 * they stood is never written into a record.
 */
import { persistentAtom } from "@nanostores/persistent";
import * as turf from "@turf/turf";
import { atom } from "nanostores";

import { questions } from "@/lib/context";
import { edition } from "@/lib/edition";
import { currentFix } from "@/lib/share/seekerLocation";

import { askedSince } from "./curseEffects";
import { activeCurses, lift } from "./curses";
import { asks, gameNow, records, sizeNow } from "./ledger";
import { type Curse, endOf, type GameClock, type Queue } from "./model";

export interface Spot {
    lat: number;
    lng: number;
}

export const metres = (a: Spot, b: Spot) =>
    turf.distance([a.lng, a.lat], [b.lng, b.lat], { units: "meters" });

export const here = (): Spot | null => {
    const fix = currentFix();
    return fix && { lat: fix.lat, lng: fix.lng };
};

/** Where a map question was asked from; a thermometer at its end. */
export const placeOf = (key: number): Spot | null => {
    const data = questions.get().find((q) => q.key === key)?.data as any;
    if (!data) return null;
    const lat = data.latB ?? data.lat;
    const lng = data.lngB ?? data.lng;
    return typeof lat === "number" && typeof lng === "number"
        ? { lat, lng }
        : null;
};

const bySize = (metric: number[], miles: number[]) => {
    const i = ["small", "medium", "large"].indexOf(sizeNow.get());
    return edition.get() === "imperial"
        ? miles[i] * 1609.344
        : metric[i] * 1000;
};

/* Blind Wanderer */

/** Where this phone first saw the curse. */
const starts = persistentAtom<Record<string, Spot>>(
    "curseStarts",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

/** How near the old place counts as back there. */
export const BACK_M = 100;

/** The last place a question was asked from before the curse. */
export const rewindTarget = (curse: Curse) =>
    asks
        .get()
        .filter((a) => a.at <= curse.at)
        .reverse()
        .map((a) => placeOf(a.key))
        .find(Boolean) ?? null;

export interface Progress {
    /** Metres moved, or still to go back. */
    now: number | null;
    need: number;
    done: boolean;
}

/** How far the seekers are with a curse about moving; null for the others. */
export const progressOf = (curse: Curse, at = here()): Progress | null => {
    if (curse.card === "blind-wanderer") {
        const need = bySize([2, 5, 15], [1, 3, 10]);
        const start = starts.get()[curse.id];
        const moved = at && start ? metres(start, at) : null;
        return { now: moved, need, done: moved !== null && moved >= need };
    }
    const target = curse.card === "rewind" && rewindTarget(curse);
    if (!target) return null;
    const away = at ? metres(at, target) : null;
    return { now: away, need: BACK_M, done: away !== null && away <= BACK_M };
};

/** For a seeker phone: opens asking once the seekers are where they must be. */
export const checkPlace = (at = here()) => {
    if (!at) return;
    for (const curse of activeCurses()) {
        if (curse.card === "blind-wanderer" && !starts.get()[curse.id]) {
            starts.set({ ...starts.get(), [curse.id]: at });
        }
        if (curse.blocks && progressOf(curse, at)?.done) lift(curse.id);
    }
};

/* Plagued Word */

export interface Circle {
    id: string;
    center: Spot;
    /** Metres. */
    radius: number;
}

/** Where no question may be asked: one circle for each asked since. */
export const closedCircles = (): Circle[] => {
    const pauses = (records.get()["q:game"] as GameClock | null)?.pauses;
    const radius = bySize([0.5, 2, 8], [0.25, 1, 5]);
    return activeCurses(gameNow())
        .filter((c) => c.card === "plagued-word")
        .flatMap((curse) =>
            askedSince(curse)
                .filter((ask) => ask.at < endOf(curse, pauses))
                .flatMap((ask) => {
                    const center = placeOf(ask.key);
                    return center
                        ? [{ id: `${curse.id}-${ask.key}`, center, radius }]
                        : [];
                }),
        );
};

/** The question which waits for a word, as the seekers are in a circle. */
export const closedAsk = atom<Queue | null>(null);

export const inClosedCircle = (question: Queue) => {
    const at = here() ?? (question.photo ? null : placeOf(question.key));
    return (
        !!at && closedCircles().some((c) => metres(c.center, at) <= c.radius)
    );
};
