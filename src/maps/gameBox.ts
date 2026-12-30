/** The box around the game area, and map data which is loaded for it. */
import * as turf from "@turf/turf";

import { mapGeoJSON, polyGeoJSON } from "@/lib/context";

import { readCache, writeCache } from "./api/cache";
import { CacheType, type RequestOptions } from "./api/types";
import type { Box } from "./nearestShape";

export type Spot = { lat: number; lng: number };

/** The game area with a margin, and the pin where that is outside of it. */
export const gameBox = ({ lat, lng }: Spot): Box => {
    const area = polyGeoJSON.get() ?? mapGeoJSON.get();
    const [west, south, east, north] = area?.features.length
        ? turf.bbox(area)
        : [lng - 0.5, lat - 0.5, lng + 0.5, lat + 0.5];
    const edge = 0.05;
    // Rounded outwards, so that a pin which moves a little asks nothing new
    const low = (x: number) => Math.floor((x - edge) * 10) / 10;
    const high = (x: number) => Math.ceil((x + edge) * 10) / 10;
    return [
        Math.max(-180, low(Math.min(west, lng))),
        Math.max(-85, low(Math.min(south, lat))),
        Math.min(180, high(Math.max(east, lng))),
        Math.min(85, high(Math.max(north, lat))),
    ];
};

export class MapDataError extends Error {}

export const loadFile = async (
    url: string,
    { signal }: RequestOptions,
    usable: (response: Response) => Promise<boolean> = async () => true,
) => {
    const cached = await readCache(url, CacheType.PERMANENT_CACHE);
    if (cached) return cached;
    let response: Response;
    try {
        response = await fetch(url, { signal });
    } catch (error) {
        signal?.throwIfAborted();
        throw new MapDataError(
            "Could not load the map data. Try again online.",
            {
                cause: error,
            },
        );
    }
    // Some services answer an error as if all were well
    if (!response.ok || !(await usable(response.clone()))) {
        throw new MapDataError("The map data is not available now.");
    }
    await writeCache(url, response, CacheType.PERMANENT_CACHE);
    return response;
};
