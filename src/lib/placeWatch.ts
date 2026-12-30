/**
 * Whether the hider is where they should be, from a GPS which drifts and jumps.
 * Pure. One position never decides: a middle of the last ones does, only exact
 * ones count, and between "surely out" and "in" it stays what it was.
 */
import { EXACT_M, type GpsFix } from "./spotGps";

type Place = { lat: number; lng: number };

export type PlaceState = "in" | "out";

export interface PlaceNow {
    /** Null as long as there are too few exact positions. */
    state: PlaceState | null;
    /** Metres beyond the place, 0 or less within; a middle as well. */
    gap: number;
    /** The same less what GPS is off by: at least so far. */
    sure: number;
    /** Since when it is so, by the first of the positions which say it. */
    since: number;
}

/** The middle is taken over this time, */
const WINDOW_MS = 30_000;
/** or over so many positions if they come rarely, but no older ones. */
const LEAST = 4;
const OLDEST_MS = 4 * 60_000;
/** All of them within less than this say nothing yet. */
const SPAN_MS = 15_000;

const middle = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const half = Math.floor(sorted.length / 2);
    return sorted.length % 2
        ? sorted[half]
        : (sorted[half - 1] + sorted[half]) / 2;
};

export const newPlaceWatch = () => {
    let key = "";
    let seen: { at: number; gap: number; sure: number }[] = [];
    let state: PlaceState | null = null;
    let since = 0;
    return {
        reset: () => {
            [key, seen, state] = ["", [], null];
        },
        /**
         * `gapOf`: metres from a position to the place, 0 or less within it;
         * `allowed`: so far out is still in. Another `of` starts anew.
         */
        take: (
            of: string,
            fix: GpsFix,
            gapOf: (at: Place) => number,
            allowed: number,
        ): PlaceNow => {
            if (of !== key) [key, seen, state] = [of, [], null];
            if (fix.accuracy <= EXACT_M) {
                const gap = gapOf(fix);
                seen.push({ at: fix.at, gap, sure: gap - fix.accuracy });
            }
            const young = seen.filter((x) => fix.at - x.at <= OLDEST_MS);
            const now = young.filter((x) => fix.at - x.at <= WINDOW_MS);
            seen = now.length >= LEAST ? now : young.slice(-LEAST);
            const gap = seen.length ? middle(seen.map((x) => x.gap)) : 0;
            const sure = seen.length ? middle(seen.map((x) => x.sure)) : 0;
            if (seen.length === 0) state = null;
            else if (
                seen.length >= LEAST &&
                seen.at(-1)!.at - seen[0].at >= SPAN_MS
            ) {
                const next: PlaceState | null =
                    sure > allowed ? "out" : gap <= allowed ? "in" : state;
                if (next !== state) [state, since] = [next, seen[0].at];
            }
            return { state, gap, sure, since };
        },
    };
};
