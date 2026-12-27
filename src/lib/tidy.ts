/** Clears what earlier games left on this phone. */
import * as turf from "@turf/turf";

import { mapGeoJSON } from "@/lib/context";
import { forgetPhotos } from "@/lib/game/photos";
import { CacheType, clearCache, determineCache } from "@/maps/api";

/** Around the game area, as places close by count for questions as well. */
const MARGIN_KM = 40;

type Box = [number, number, number, number];

/** The first place in a map answer; null when it has none. */
export const placeIn = (data: any): [number, number] | null => {
    for (const x of data?.elements ?? []) {
        const at = x?.center ?? x;
        if (Number.isFinite(at?.lon) && Number.isFinite(at?.lat)) {
            return [at.lon, at.lat];
        }
        const { minlon, minlat, maxlon, maxlat } = x?.bounds ?? {};
        if (Number.isFinite(minlon) && Number.isFinite(minlat)) {
            return [(minlon + maxlon) / 2, (minlat + maxlat) / 2];
        }
    }
    return null;
};

const isInside = ([lng, lat]: [number, number], [w, s, e, n]: Box) =>
    lng >= w && lng <= e && lat >= s && lat <= n;

/** Map data of other areas. That of the present one stays, to work offline. */
export const forgetOtherAreas = async () => {
    const area = mapGeoJSON.get();
    // Not known yet, so nothing can be told apart
    if (!area?.features.length) return;
    const box = turf.bbox(
        turf.buffer(turf.bboxPolygon(turf.bbox(area)), MARGIN_KM, {
            units: "kilometers",
        })!,
    ) as Box;
    for (const type of Object.values(CacheType)) {
        try {
            const cache = await determineCache(type);
            for (const key of await cache.keys()) {
                const answer = await cache.match(key);
                const place = placeIn(
                    await answer?.json().catch(() => undefined),
                );
                if (place && !isInside(place, box)) await cache.delete(key);
            }
        } catch (e) {
            console.log(e); // Probably a caches not supported error
        }
    }
};

/** For a new game: without the photos and areas of the ones before. */
export const tidyUp = async () => {
    await Promise.all([forgetPhotos(), forgetOtherAreas()]);
};

/** For a start as on the first day. */
export const forgetAll = async () => {
    await Promise.all([
        forgetPhotos(),
        ...Object.values(CacheType).map((type) => clearCache(type)),
    ]);
};
