/** Links which open Google Maps: the app on a phone, else the website. */
export interface MapsPoint {
    lat: number;
    lng: number;
}

const BASE = "https://www.google.com/maps";
/** About a metre; no signs of how exact the phone measured. */
const pair = ({ lat, lng }: MapsPoint) =>
    encodeURIComponent(`${+lat.toFixed(5)},${+lng.toFixed(5)}`);

/** Shows the place with a pin. */
export const mapsPointUrl = (at: MapsPoint) =>
    `${BASE}/search/?api=1&query=${pair(at)}`;

/** The way there from where the phone is, by public transport. */
export const mapsRouteUrl = (
    at: MapsPoint,
    mode: "transit" | "walking" = "transit",
) => `${BASE}/dir/?api=1&destination=${pair(at)}&travelmode=${mode}`;

/** As Google Maps and our own pasting understand it: "49.6, 6.13". */
export const coordinatesText = ({ lat, lng }: MapsPoint) =>
    `${+lat.toFixed(5)}, ${+lng.toFixed(5)}`;
