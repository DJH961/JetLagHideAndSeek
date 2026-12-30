import * as turf from "@turf/turf";
import _ from "lodash";
import osmtogeojson from "osmtogeojson";

import { AREA_PACKS, listedTags, loadAreaFile } from "@/lib/areas";
import {
    additionalMapGeoLocations,
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoLocation,
    mergeDuplicates,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import {
    findPlacesInZone,
    normalizeToStationFeatures,
    type RequestOptions,
    type StationPlace,
} from "@/maps/api";
import {
    extractStationLabel,
    extractStationName,
    mergeDuplicateStation,
} from "@/maps/geo-utils";
import type { Units } from "@/maps/schema";
import { TRAIN_FILTERS } from "@/maps/trainStations";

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
            ...listedTags(String(f.properties?.id)),
        },
    }));

/**
 * OpenStreetMap names platforms and the tracks of a funicular "A" or "B". They
 * take the name of the stop beside them, and a track beside one goes.
 */
export const tidyStations = (places: StationPlace[]): StationPlace[] => {
    const isShort = (place: StationPlace) =>
        (extractStationName(place)?.length ?? 3) <= 2;
    const isTrack = ({ properties }: StationPlace) =>
        properties.railway === "funicular" &&
        String(properties.id).startsWith("way/");
    const named = places.filter(
        (x) => (extractStationName(x)?.length ?? 0) > 2 && !isTrack(x),
    );
    /** Mapped twice, as an outline and as a point: the point stays. */
    const isOutline = ({ properties: p, geometry }: StationPlace) =>
        /^(way|relation)\//.test(String(p.id)) &&
        ["station", "halt"].includes(p.railway ?? "") &&
        places.some(
            (x) =>
                String(x.properties.id).startsWith("node/") &&
                x.properties.railway === p.railway &&
                x.properties.name === p.name &&
                turf.distance(x, geometry, { units: "meters" }) <= 150,
        );
    return places.flatMap((place): StationPlace[] => {
        if (isOutline(place)) return [];
        const track = isTrack(place);
        if (!String(place.properties.id).includes("/")) return [place];
        if (!track && !isShort(place)) return [place];
        const near = _.minBy(
            named.map((x) => ({
                name: String(extractStationName(x)),
                metres: turf.distance(place, x, { units: "meters" }),
            })),
            "metres",
        );
        const found = near && near.metres <= (track ? 300 : 150);
        if (found && track) return [];
        const name = found ? near.name : track ? "Funicular" : null;
        return name
            ? [
                  {
                      ...place,
                      properties: {
                          ...place.properties,
                          name,
                          "name:en": name,
                      },
                  },
              ]
            : [place];
    });
};

/** Museum and miniature railways, which take nobody anywhere. */
export const isForFun = (tags: Record<string, string> = {}) =>
    tags.usage === "tourism" ||
    tags.station === "miniature" ||
    tags["railway:preserved"] === "yes";

/** Every type the Stations panel offers, without refinements of another one. */
const SUPERSET_FILTERS = [
    "[railway=station]",
    "[railway=halt]",
    "[railway=tram_stop]",
    "[railway=stop]",
    "[railway=funicular]",
    "[highway=bus_stop]",
    "[amenity=ferry_terminal]",
    "[public_transport=platform][platform=ferry]",
    "[aerialway=station]",
];

/** The `[key=value]` and `[key!=value]` parts, or null for anything else. */
const parseFilter = (filter: string) =>
    /^(\[[\w:]+!?=[\w:]+\])+$/.test(filter)
        ? [...filter.matchAll(/\[([\w:]+)(!?=)([\w:]+)\]/g)].map(
              ([, key, operator, value]) => ({
                  key,
                  equal: operator === "=",
                  value,
              }),
          )
        : null;

/** As Overpass does it: `!=` also matches when the key is missing. */
export const matchesFilter = (tags: Record<string, string>, filter: string) =>
    !!parseFilter(filter)?.every(
        ({ key, equal, value }) => (tags[key] === value) === equal,
    );

/** Whether everything `filter` finds is among the superset. */
const isCovered = (filter: string) => {
    const clauses = parseFilter(filter);
    return (
        !!clauses &&
        SUPERSET_FILTERS.some((superset) =>
            parseFilter(superset)!.every((part) =>
                clauses.some(
                    (x) =>
                        x.equal && x.key === part.key && x.value === part.value,
                ),
            ),
        )
    );
};

const findSuperset = (options: RequestOptions) =>
    findPlacesInZone(
        SUPERSET_FILTERS[0],
        "Finding stations...",
        "nwr",
        "center",
        SUPERSET_FILTERS.slice(1),
        0,
        options,
    );

/** Downloads the stations of all types, so that changing them needs no network. */
export const loadStationSuperset = async (
    signal?: AbortSignal,
    onData?: RequestOptions["onData"],
): Promise<void> => {
    await findSuperset({ signal, onData });
};

/**
 * The train stations of a game in all of a pack's area come with the app: map
 * servers may be down when somebody joins. Null for any other game.
 */
const ownStations = async (options: string[]): Promise<any> => {
    const pack =
        !polyGeoJSON.get() &&
        additionalMapGeoLocations.get().length === 0 &&
        options.every((filter) =>
            // Also without metro, for example
            TRAIN_FILTERS.some((x) => filter.startsWith(x)),
        )
            ? AREA_PACKS.find(
                  (x) =>
                      x.stations &&
                      x.relation === mapGeoLocation.get().properties.osm_id,
              )
            : undefined;
    return pack ? await loadAreaFile(pack, "stations") : null;
};

/** The stations of all types, only if downloaded before. */
const cachedSuperset = async (options: RequestOptions) => {
    try {
        return await findSuperset({ ...options, cachedOnly: true });
    } catch {
        options.signal?.throwIfAborted();
        return null;
    }
};

/** The [west, south, east, north] box of the downloaded stations of all types. */
export const supersetBox = async (
    signal?: AbortSignal,
): Promise<number[] | null> => {
    const data = await cachedSuperset({ signal });
    if (!data?.elements.length) return null;
    return turf.bbox(
        turf.featureCollection(
            data.elements.map((x: any) =>
                turf.point([x.center?.lon ?? x.lon, x.center?.lat ?? x.lat]),
            ),
        ),
    );
};

/**
 * All stations in the game area for the current station settings (types,
 * custom stations, merged duplicates), without hiding zones around them.
 * Includes the disabled ones, for choosing them.
 */
export const loadAllStations = async (
    signal?: AbortSignal,
    onData?: RequestOptions["onData"],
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

        // Never downloads all types here: for a whole country that is too much
        const own = await ownStations(options);
        const superset = own
            ? own
            : options.every(isCovered)
              ? await cachedSuperset({ signal, onData })
              : null;
        const data = superset
            ? {
                  ...superset,
                  elements: superset.elements.filter((x: any) =>
                      options.some((filter) =>
                          matchesFilter(x.tags ?? {}, filter),
                      ),
                  ),
              }
            : await findPlacesInZone(
                  options[0],
                  "Finding stations...",
                  "nwr",
                  "center",
                  options.slice(1),
                  0,
                  { signal, onData, ...(!onData && { priority: "core" }) },
              );
        signal?.throwIfAborted();
        places = tidyStations(
            osmtogeojson({
                ...data,
                elements: data.elements.filter((x: any) => !isForFun(x.tags)),
            }).features as unknown as StationPlace[],
        );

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

/** The stations that take part in the game: all but the disabled ones. */
export const loadStations = async (
    signal?: AbortSignal,
): Promise<StationPlace[]> => {
    const places = await loadAllStations(signal);
    const disabled = new Set(disabledStations.get());
    return places.filter((x) => !disabled.has(x.properties.id));
};

/** For a station which is not on the map yet; null where there is none. */
export const stationName = async (
    id: string,
    signal?: AbortSignal,
): Promise<string | null> => {
    const places = await loadAllStations(signal);
    const found = places.find((x) => x.properties.id === id);
    return found ? String(extractStationLabel(found)) : null;
};
