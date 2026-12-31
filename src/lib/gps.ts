/**
 * The only way to this phone's location. While the player plays without GPS,
 * nothing here touches the device: whoever asks gets the place which the
 * player chose on the map. Positions are never logged.
 */
import { persistentAtom } from "@nanostores/persistent";

import { hider } from "@/lib/hider";

const json = { encode: JSON.stringify, decode: JSON.parse };

/** "Play without GPS", for the whole phone. */
export const noGps = persistentAtom<boolean>("playWithoutGps", false, json);

/** Where a seeker without GPS says they are. A hider has their spot. */
export const handPlace = persistentAtom<{ lat: number; lng: number } | null>(
    "placeWithoutGps",
    null,
    json,
);

export const NO_PLACE = "Set your place on the map first, with “Me”.";
/** Metres. As good as GPS, for phones which look at it. */
const HAND_ACCURACY = 5;

const device = () =>
    typeof navigator === "undefined" ? undefined : navigator.geolocation;

const positionOf = ({ lat, lng }: { lat: number; lng: number }) => {
    const coords = {
        latitude: lat,
        longitude: lng,
        accuracy: HAND_ACCURACY,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
    };
    return { coords, timestamp: Date.now() } as GeolocationPosition;
};

const problem = (message: string) =>
    ({
        code: 2,
        message,
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
    }) as GeolocationPositionError;

interface Watch {
    args: Parameters<Geolocation["watchPosition"]>;
    /** Stops what runs for it now. */
    stop: () => void;
}
const watches = new Map<number, Watch>();
let lastId = 0;

/** Always later, as from a device. */
const giveHandPlace = ([onFix]: Watch["args"]) => {
    const timer = setTimeout(() => {
        const place = handPlace.get();
        // Followed only by seekers: a hider's place must not come this way
        if (noGps.get() && place && !hider.get().enabled) {
            onFix(positionOf(place));
        }
    });
    return () => clearTimeout(timer);
};

const run = (watch: Watch) => {
    watch.stop();
    if (noGps.get()) {
        watch.stop = giveHandPlace(watch.args);
        return;
    }
    const from = device();
    const [onFix, onError, options] = watch.args;
    let on = true;
    // A late answer of the device must not come through
    const id = from?.watchPosition(
        (position) => on && onFix(position),
        (error) => on && onError?.(error),
        options,
    );
    watch.stop = () => {
        on = false;
        if (id !== undefined) from?.clearWatch(id);
    };
};

const switching: Geolocation = {
    watchPosition: (...args) => {
        const watch: Watch = { args, stop: () => {} };
        const id = ++lastId;
        watches.set(id, watch);
        run(watch);
        return id;
    },
    clearWatch: (id) => {
        const watch = watches.get(id);
        watches.delete(id);
        watch?.stop();
    },
    getCurrentPosition: (onFix, onError, options) => {
        if (!noGps.get()) {
            return device()?.getCurrentPosition(
                (position) => !noGps.get() && onFix(position),
                onError,
                options,
            );
        }
        const { enabled, spot } = hider.get();
        const place = enabled ? spot : handPlace.get();
        setTimeout(() => {
            // Another role since then
            if (hider.get().enabled !== enabled) return;
            if (place) onFix(positionOf(place));
            else {
                onError?.(problem(enabled ? "Set your spot first." : NO_PLACE));
            }
        });
    },
};

/** Undefined where the device has none and it is wanted. */
export const gps = (): Geolocation | undefined =>
    noGps.get() || device() ? switching : undefined;

/** Whether the browser would give the location; null where it does not say. */
export const gpsPermission = async (): Promise<PermissionStatus | null> =>
    typeof navigator === "undefined"
        ? null
        : ((await navigator.permissions
              ?.query({ name: "geolocation" })
              .catch(() => null)) ?? null);

const again = () => watches.forEach(run);
noGps.listen(again);
handPlace.listen(() => noGps.get() && again());
