/**
 * What a GPS position is worth for the hider's own spot, and whether the
 * hider stands still. Pure, and only on this phone.
 */
export interface GpsFix {
    lat: number;
    lng: number;
    /** Metres. */
    accuracy: number;
    /** Local clock. */
    at: number;
}

/** Rougher than this it must not move a spot which is already there. */
export const POOR_M = 100;
/** Good enough to stay fixed for an endgame. */
export const EXACT_M = 50;
/** Better than nothing, while there is no spot at all. */
export const ROUGHEST_M = 1000;
/** Metres a second; faster than any train here is a jump of the GPS. */
const JUMP_SPEED = 60;
/** So many positions in a row which agree are no jump. */
const JUMP_FIXES = 3;

/** Not moved for so long, the app offers to lock the spot. */
export const STILL_MS = 5 * 60_000;
/** So far, or as far as the GPS is wrong, still counts as not moved. */
export const STILL_M = 30;
/** One position outside may be noise, so many in a row are not. */
const MOVED_FIXES = 3;
const MOST_SAMPLES = 600;
/** For the mean: what is this near to the best of the latest positions. */
const MEAN_M = 15;
const LATEST_MS = 30_000;

/** A position this young is "now". */
export const GPS_NOW_MS = 25_000;

type Place = { lat: number; lng: number };

/** Metres; flat, as it is asked often and only about short ways. */
const between = (a: Place, b: Place) =>
    Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos(a.lat * 0.0174533)) *
    111_195;

const mean = (fixes: GpsFix[]): Place => {
    let [lat, lng, sum] = [0, 0, 0];
    for (const fix of fixes) {
        const weight = 1 / Math.max(fix.accuracy, 5) ** 2;
        lat += fix.lat * weight;
        lng += fix.lng * weight;
        sum += weight;
    }
    return { lat: lat / sum, lng: lng / sum };
};

const isJump = (from: GpsFix, to: GpsFix) =>
    between(from, to) - from.accuracy - to.accuracy >
    JUMP_SPEED * Math.max(1, (to.at - from.at) / 1000);

export type FixWorth = "good" | "poor" | "jump";

/** Sorts out positions which are too rough or jump away for a moment. */
export const newFilter = () => {
    let last: GpsFix | null = null;
    let odd: GpsFix[] = [];
    const trust = (fix: GpsFix) => {
        last = fix;
        odd = [];
    };
    return {
        trust,
        /** After a time without GPS, any way is possible. */
        restart: () => {
            last = null;
            odd = [];
        },
        last: () => last,
        take: (fix: GpsFix): FixWorth => {
            if (!(fix.accuracy <= POOR_M)) return "poor";
            if (last && isJump(last, fix)) {
                const before = odd.at(-1);
                odd = before && !isJump(before, fix) ? [...odd, fix] : [fix];
                if (odd.length < JUMP_FIXES) return "jump";
            }
            trust(fix);
            return "good";
        },
    };
};

/** Follows whether the hider stays in one place. */
export const newStillness = () => {
    let samples: GpsFix[] = [];
    let away: GpsFix[] = [];
    let since: number | null = null;
    return {
        reset: () => {
            [samples, away, since] = [[], [], null];
        },
        /** Only good positions. Without any for a while, the same place
         *  before and after counts as not moved. */
        take: (fix: GpsFix) => {
            if (since === null) {
                [samples, since] = [[fix], fix.at];
                return;
            }
            const far = between(mean(samples), fix);
            if (far <= Math.max(STILL_M, fix.accuracy)) {
                away = [];
                samples = [...samples, fix].slice(-MOST_SAMPLES);
                return;
            }
            away = [...away, fix];
            if (away.length < MOVED_FIXES) return;
            [samples, since, away] = [away, away[0].at, []];
        },
        /** Since when the hider stands here; null if that is not known. */
        since: () => (away.length > 0 ? null : since),
        /** Where that is: a mean, in which exact positions count more. */
        place: (now: number): (Place & { accuracy: number }) | null => {
            const latest = samples.filter((x) => now - x.at <= LATEST_MS);
            if (latest.length === 0) return null;
            const best = latest.reduce((a, b) =>
                b.accuracy <= a.accuracy ? b : a,
            );
            const near = samples.filter(
                (x) =>
                    now - x.at <= STILL_MS * 2 &&
                    between(best, x) <= Math.max(MEAN_M, x.accuracy),
            );
            return { ...mean(near), accuracy: best.accuracy };
        },
    };
};

export type GpsState =
    /** Not in use. */
    | "off"
    | "searching"
    | "good"
    /** Too rough to move the spot. */
    | "poor"
    | "lost"
    | "blocked";

export interface GpsView {
    state: GpsState;
    /** When the last good position came; null before the first. */
    at: number | null;
    /** Metres, of the latest position. */
    accuracy: number | null;
}

const ago = (ms: number) => {
    const seconds = Math.max(0, Math.round(ms / 1000));
    if (seconds < 60) return `${seconds} s ago`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
    return `${Math.floor(seconds / 3600)} h ago`;
};

/** How true the spot is, in one line. */
export const spotLine = (
    spot: { updatedAt: number } | null,
    { state, at, accuracy }: GpsView,
    follow: boolean,
    now: number,
    distance: (metres: number) => string,
) => {
    const old = spot && ago(now - spot.updatedAt);
    if (!follow) {
        return spot ? `Set ${old}` : "Not set yet";
    }
    const seen = spot ? `Last seen ${old}` : "Not set yet";
    if (state === "blocked") return `Location is blocked. ${seen}`;
    if (state === "poor" && accuracy !== null) {
        return `GPS is poor, within ${distance(accuracy)}. ${seen}`;
    }
    if (state === "good" && at !== null && now - at <= GPS_NOW_MS) {
        return `Follows GPS, within ${distance(accuracy ?? 0)}`;
    }
    if (state === "lost") return `No GPS signal. ${seen}`;
    return `${seen}, looking for GPS`;
};
