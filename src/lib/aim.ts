/**
 * Where the seekers of a room want to go with a thermometer. While they plan,
 * that is the end pin. Once the start is sent it is kept in `endAtStart`, so
 * that it is never taken for the real end, and it is never sent to the hiders.
 */
import * as turf from "@turf/turf";

export interface Place {
    lat: number;
    lng: number;
}

export interface Ends {
    latA: number;
    lngA: number;
    latB: number;
    lngB: number;
    endAtStart?: Place;
}

export const metersBetween = (from: Place, to: Place) =>
    turf.distance([from.lng, from.lat], [to.lng, to.lat], {
        units: "meters",
    });

/** Closer to the start than this, the end pin was never put anywhere. */
const PARKED_M = 2;

const startOf = ({ latA, lngA }: Ends) => ({ lat: latA, lng: lngA });

/** The end pin waits at the start: nobody set the end by hand yet. */
export const isParked = (data: Ends) =>
    metersBetween(startOf(data), { lat: data.latB, lng: data.lngB }) < PARKED_M;

/** Only while travelling: the place they planned to go to. */
export const aimOf = (data: Ends): Place | null =>
    data.endAtStart && metersBetween(startOf(data), data.endAtStart) >= PARKED_M
        ? data.endAtStart
        : null;
