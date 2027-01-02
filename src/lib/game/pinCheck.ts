/**
 * Whether the pin of a question is where the seekers are. Hiders are told only
 * how far off it was, as record `q:off-<key>`, never a place.
 */
import { persistentAtom } from "@nanostores/persistent";
import * as turf from "@turf/turf";
import { atom } from "nanostores";

import { questions } from "@/lib/context";
import { gps, gpsPermission, noGps } from "@/lib/gps";
import { hider } from "@/lib/hider";
import { commitPinMove } from "@/lib/pinMove";
import { players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { currentFix } from "@/lib/share/seekerLocation";
import { hasPin } from "@/maps/customZones";
import type { Question } from "@/maps/schema";

export interface PinOff {
    metres: number;
    /** When it was asked, as the question may be taken back and asked anew. */
    at: number;
}

/** A pin set by hand or a large station is no reason to warn. What GPS says of
 *  its own error comes on top. */
export const NEAR_ENOUGH_M = 50;
/** To ask by itself, GPS has to be this good. */
const GOOD_M = 100;
/** Older, somebody on a train is somewhere else. */
const FRESH_MS = 30_000;
/** A phone that lies still tells its place only once a minute. */
const OTHERS_FRESH_MS = 2 * 60_000;
/** Worse says nothing. */
const ROUGH_M = 1000;
const WAIT_MS = 2500;

interface Spot {
    lat: number;
    lng: number;
}
type Place = Spot & { accuracy: number; at: number };
let last: Place | null = null;

/** Also from who watches for another reason. */
export const noteFix = (coords: GeolocationCoordinates) => {
    last = {
        lat: coords.latitude,
        lng: coords.longitude,
        accuracy: coords.accuracy,
        at: Date.now(),
    };
    return last;
};

export const metres = (a: Spot, b: Spot) =>
    turf.distance([a.lng, a.lat], [b.lng, b.lat], { units: "meters" });

const ofCurse = (question: Question) =>
    (question.data as { curse?: string }).curse !== undefined;

/** Where a question says that the seekers are; a thermometer at its end. */
export const pinOf = (question: Question, start = false): Spot | null => {
    if (!hasPin(question) || ofCurse(question)) return null;
    const data = question.data as any;
    const lat = question.id === "thermometer" && !start ? data.latB : data.lat;
    const lng = question.id === "thermometer" && !start ? data.lngB : data.lng;
    return { lat: lat ?? data.latA, lng: lng ?? data.lngA };
};

/** Metres between a pin and the nearest seeker known; 0 if that is fine. */
export const offBy = (
    pin: Spot,
    places: (Spot & { accuracy: number })[],
): number => {
    const good = places.filter((x) => x.accuracy <= ROUGH_M);
    if (!good.length) return 0;
    const near = good.some(
        (x) => metres(pin, x) <= NEAR_ENOUGH_M + Math.max(0, x.accuracy),
    );
    return near ? 0 : Math.round(Math.min(...good.map((x) => metres(pin, x))));
};

const isFresh = (place: { at: number } | null, now = Date.now()) =>
    !!place && now - place.at < FRESH_MS;

/** The other seekers who share where they are. */
export const otherSeekers = () => {
    const session = room.get();
    if (!session) return [];
    const now = Date.now() + (session.state.clockOffset ?? 0);
    return players
        .get()
        .flatMap(({ role, isMe, location }) =>
            role === "seeker" &&
            !isMe &&
            location &&
            now - location.at < OTHERS_FRESH_MS
                ? [location]
                : [],
        );
};

/** This phone, if its place is known now, and with it the other seekers. */
const places = () => {
    const fix = currentFix();
    const own = isFresh(fix) ? fix! : isFresh(last) ? last! : null;
    // Without a good one this phone cannot say that a pin is wrong
    if (!own || own.accuracy > ROUGH_M || noGps.get()) return [];
    return [own, ...otherSeekers()];
};

/** Looks once, and only where the browser may without asking. */
const look = async () => {
    if (isFresh(currentFix()) || isFresh(last)) return;
    if ((await gpsPermission())?.state !== "granted") return;
    await new Promise<void>((done) => {
        const timer = setTimeout(done, WAIT_MS);
        const end = () => {
            clearTimeout(timer);
            done();
        };
        const from = gps();
        if (!from) return end();
        from.getCurrentPosition(
            ({ coords }) => {
                noteFix(coords);
                end();
            },
            end,
            {
                enableHighAccuracy: true,
                maximumAge: FRESH_MS / 2,
                timeout: WAIT_MS,
            },
        );
    });
};

/** Questions of this phone which go out once it is at their pin. */
export const asksThere = persistentAtom<number[]>("asksThere", [], {
    encode: JSON.stringify,
    decode: JSON.parse,
});

export const askThere = (key: number) =>
    asksThere.set([...asksThere.get().filter((k) => k !== key), key]);

export const notThere = (key: number) => {
    if (asksThere.get().includes(key)) {
        asksThere.set(asksThere.get().filter((k) => k !== key));
    }
};

/** Whether somebody at `place` may ask there. A rough position may not. */
export const isThere = (pin: Spot, place: Spot & { accuracy: number }) =>
    place.accuracy <= GOOD_M && metres(pin, place) <= NEAR_ENOUGH_M;

/** As far as is known now, without waiting. */
export const pinOffNow = (key: number, start = false) => {
    const question = questions.get().find((q) => q.key === key);
    const pin = question && pinOf(question, start);
    return pin && !hider.get().enabled ? offBy(pin, places()) : 0;
};

/** What `PinOffSheet.tsx` asks about. */
export const pinOffAsk = atom<{
    key: number;
    metres: number;
    /** It may also go out once they are there. */
    later: boolean;
    go: () => void;
} | null>(null);

let checking = false;
/** Runs `go` at once if the pin fits, else once the seeker confirms it. */
export const checkPin = async (
    key: number,
    go: () => void,
    { start = false, later = false } = {},
) => {
    // A second tap while it looks
    if (checking) return;
    commitPinMove();
    checking = true;
    try {
        if (!hider.get().enabled && !noGps.get()) await look();
    } catch {
        // Then nothing is known
    } finally {
        checking = false;
    }
    const metres = pinOffNow(key, start);
    if (metres) pinOffAsk.set({ key, metres, later, go });
    else go();
};
