import * as turf from "@turf/turf";
import _ from "lodash";
import osmtogeojson from "osmtogeojson";

import {
    customStations,
    displayHidingZonesOptions,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mergeDuplicates,
    useCustomStations,
} from "@/lib/context";
import {
    findPlacesInZone,
    normalizeToStationFeatures,
    type StationPlace,
} from "@/maps/api";
import { mergeDuplicateStation } from "@/maps/geo-utils";
import type { Units } from "@/maps/schema";

/** Converts a distance (e.g. the hiding radius) between the user's units. */
export const convertRadius = (value: number, from: Units, to: Units) =>
    turf.convertLength(value, from, to);

/**
 * Places around a station that can matter to anyone within `margin` of it: all
 * those closer than the nearest one plus `margin`. The search radius grows until
 * it covers that distance, for at most `maxAttempts` requests. All numbers are
 * in miles; `unit` is only used to describe a failure.
 */
export const searchNearbyLocations = async <T>({
    find,
    distanceTo,
    margin,
    unit,
    signal,
    initialRadius = 30,
    maxRadius = 300,
    maxAttempts = 10,
}: {
    find: (radius: number) => Promise<T[]>;
    distanceTo: (item: T) => Promise<number>;
    margin: number;
    unit: Units;
    signal?: AbortSignal;
    initialRadius?: number;
    maxRadius?: number;
    maxAttempts?: number;
}): Promise<T[]> => {
    let radius = initialRadius;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        signal?.throwIfAborted();
        const items = await find(radius);
        signal?.throwIfAborted();

        if (items.length === 0) {
            if (radius >= maxRadius) break;
            radius = Math.min(radius + initialRadius, maxRadius);
            continue;
        }

        const distances = await Promise.all(
            items.map(async (item) => ({
                item,
                distance: await distanceTo(item),
            })),
        );
        signal?.throwIfAborted();

        const reach = _.minBy(distances, "distance")!.distance + margin;
        if (reach > radius && radius < maxRadius) {
            radius = Math.min(reach, maxRadius);
            continue;
        }

        return distances.filter((x) => x.distance <= reach).map((x) => x.item);
    }

    const searched = Math.round(convertRadius(radius, "miles", unit));
    throw new Error(`No matching places found within ${searched} ${unit}`);
};

const customStationPlaces = (): StationPlace[] =>
    normalizeToStationFeatures(customStations.get()).features.map((f) => ({
        type: "Feature",
        geometry: f.geometry,
        properties: {
            id:
                f.properties?.id ||
                `${f.geometry.coordinates[1]},${f.geometry.coordinates[0]}`,
            name: f.properties?.name,
        },
    }));

/**
 * All stations in the game area for the current station settings (types,
 * custom stations, merged duplicates), without hiding zones around them.
 */
export const loadStations = async (
    signal?: AbortSignal,
): Promise<StationPlace[]> => {
    signal?.throwIfAborted();

    // Read all settings up front so one load never mixes two configurations
    const useCustom = useCustomStations.get();
    const includeDefault = includeDefaultStations.get();
    const options = displayHidingZonesOptions.get();
    const custom = useCustom ? customStationPlaces() : [];
    const merge = mergeDuplicates.get();
    const radius = hidingRadius.get();
    const units = hidingRadiusUnits.get();

    let places: StationPlace[];

    if (useCustom && !includeDefault) {
        places = custom;
    } else {
        if (options.length === 0) {
            throw new Error("At least one place type must be selected");
        }

        const data = await findPlacesInZone(
            options[0],
            "Finding stations...",
            "nwr",
            "center",
            options.slice(1),
            0,
            { signal },
        );
        signal?.throwIfAborted();
        places = osmtogeojson(data).features as unknown as StationPlace[];

        if (custom.length > 0) {
            places = _.uniqBy([...places, ...custom], (station) => {
                const id = station.properties.id;
                return id?.includes("/")
                    ? `id:${id}`
                    : `pt:${station.geometry.coordinates[1]},${station.geometry.coordinates[0]}`;
            });
        }
    }

    if (merge) {
        places = await mergeDuplicateStation(places, radius, units);
        signal?.throwIfAborted();
    }

    return places;
};
