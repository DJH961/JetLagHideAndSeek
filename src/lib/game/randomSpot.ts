/**
 * The photo of a random place: the app draws where in the zone the hiders have
 * to go and which way they face. It stays on this phone, as it tells where the
 * zone is; it is never derived from anything the seekers know.
 */
import { persistentAtom } from "@nanostores/persistent";
import * as turf from "@turf/turf";

import { asks } from "./ledger";

export interface RandomSpot {
    /** Degrees from north, clockwise. */
    bearing: number;
    /** Part of the zone's radius. */
    share: number;
    facing: number;
}

export const RANDOM_PHOTO = "x-random";

export const randomSpots = persistentAtom<Record<string, RandomSpot>>(
    "randomSpots",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

/** Every place in the zone is equally likely, so far ones come more often. */
export const drawSpot = (random: () => number = Math.random): RandomSpot => ({
    bearing: Math.floor(random() * 360),
    share: Math.sqrt(random()),
    facing: Math.floor(random() * 360),
});

/** Rolls it, and forgets those of former games. */
export const drawSpotFor = (askKey: number) => {
    const asked = new Set(asks.get().map((a) => String(a.key)));
    randomSpots.set({
        ...Object.fromEntries(
            Object.entries(randomSpots.get()).filter(([key]) => asked.has(key)),
        ),
        [askKey]: drawSpot(),
    });
};

/** Where that is; `radius` in kilometres. */
export const spotPlace = (
    station: { lat: number; lng: number },
    radius: number,
    { bearing, share }: RandomSpot,
) => {
    const [lng, lat] = turf.destination(
        [station.lng, station.lat],
        radius * share,
        bearing,
        { units: "kilometers" },
    ).geometry.coordinates;
    return { lat, lng };
};

const WINDS = [
    "north",
    "north-east",
    "east",
    "south-east",
    "south",
    "south-west",
    "west",
    "north-west",
];
export const windName = (degrees: number) =>
    WINDS[Math.round((degrees % 360) / 45) % 8];
