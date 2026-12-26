import * as turf from "@turf/turf";

import type { StationPlace } from "@/maps/api";
import { arcDistance } from "@/maps/geo-utils/operators";

const PLATFORM = /[\s,]+((?:Q\.?|Quai|Platform|Gleis)\s*\d+[a-z]?)$/i;

/**
 * Names without what only tells platforms apart: "Luxembourg, Hamilius Q.2"
 * becomes "Hamilius" where most stops start with "Luxembourg, ".
 */
const plainNames = (places: StationPlace[]) => {
    const names = places.map((x) => x.properties.name ?? "");
    const prefixes = new Map<string, number>();
    for (const name of names) {
        const prefix = /^[^,]+, /.exec(name)?.[0];
        if (prefix) prefixes.set(prefix, (prefixes.get(prefix) ?? 0) + 1);
    }
    const [common, count] = [...prefixes].sort((a, b) => b[1] - a[1])[0] ?? [
        "",
        0,
    ];
    const shared = count > 1 && count * 2 > names.length ? common : "";
    const bare = (name: string) =>
        (name.startsWith(shared) ? name.slice(shared.length) : name)
            .replace(PLATFORM, "")
            .trim() || name;
    const known = new Set(names.map(bare));
    return (name: string) => {
        const plain = bare(name);
        // "Luxembourg, Hamilius" where the tram's stop is just "Hamilius"
        const rest = /^[^,]+, (.+)$/.exec(plain)?.[1];
        return rest && known.has(rest) ? rest : plain;
    };
};

/** Every real location, with merged stations taken apart again. */
export const allStops = (places: StationPlace[]): StationPlace[] =>
    places.flatMap((place) => place.stops ?? [place]);

const isRail = ({ properties }: any) =>
    properties?.railway !== undefined || properties?.tram === "yes";

/** The most central rail stop of a group, or bus stop where there is none. */
const representative = (group: any[]) => {
    const rail = group.filter(isRail);
    const candidates = rail.length ? rail : group;
    const spread = (place: any) =>
        group.reduce(
            (sum, other) => sum + turf.distance(place.geometry, other.geometry),
            0,
        );
    return candidates
        .map((place) => ({ place, spread: spread(place) }))
        .sort(
            // Every phone must keep the same one
            (a, b) =>
                a.spread - b.spread ||
                String(a.place.properties?.id).localeCompare(
                    String(b.place.properties?.id),
                ),
        )[0].place;
};

/**
 * Merges stops of the same name into one of them, so that it lies on a stop
 * the map shows and not between two platforms.
 * @param places    Array of all unmerged stations
 * @param radius    Radius of the hiding zone
 * @param units     turf.Units unit of the radius ("miles", "kilometers" etc.)
 * @returns         Array of all merged stations
 */
export async function mergeDuplicateStation(
    places: StationPlace[],
    radius: number,
    units: turf.Units,
): Promise<StationPlace[]> {
    const plain = plainNames(places);
    places = places.map((place) =>
        place.properties.name
            ? {
                  ...place,
                  properties: {
                      ...place.properties,
                      name: plain(place.properties.name),
                      platform: PLATFORM.exec(place.properties.name)?.[1],
                  },
              }
            : place,
    );
    const grouped = new Map<string, any[]>();
    // 1. Group by name
    for (const place of places) {
        const name = place.properties.name ?? "";
        // Check if the group already exist, if not add a new group entry.
        if (!grouped.has(name)) {
            grouped.set(name, [place]);
        } else {
            // group already exist, need to check all groups and all members if their zones are shared
            let placeAdded = false;
            for (const group of grouped) {
                // check all groups
                const groupValues = group[1];

                // if the name matches the first group members name, check all members
                if (groupValues[0].properties.name == name) {
                    let shareZones: boolean = false;
                    for (const groupPlace of groupValues) {
                        const station1: Location = {
                            coordinates: place.geometry.coordinates,
                        };
                        const station2: Location = {
                            coordinates: groupPlace.geometry.coordinates,
                        };
                        shareZones = await checkIfStationsShareZones(
                            station1,
                            station2,
                            radius,
                            units,
                        );
                        if (!shareZones) {
                            // new zone does not overlap with a station, leave early
                            break;
                        }
                    }
                    if (shareZones) {
                        // add to group if all stations share the zone
                        groupValues.push(place);
                        placeAdded = true;
                        break; // leave group search, as the new place is already added
                    }
                }
            }

            if (!placeAdded) {
                // if we arrive here, we need to make a new group with a unique key

                // searching for all groups containing the station name to find latest index
                const matches = Array.from(grouped.entries()).filter(
                    ([key]) => typeof key === "string" && key.includes(name),
                );
                const lastGroup = matches.at(-1); // last group has the latest index
                let lastKey = "0";
                if (lastGroup) {
                    lastKey = lastGroup[0];
                }
                const lastIdx = Number(lastKey.split("#")[1] ?? "0");
                const nextIdx = lastIdx + 1;
                const key: string = name + "#" + nextIdx.toString();
                // New key example: "Station Name#1"
                grouped.set(key, [place]);
            }
        }
    }

    // 2. One member stands for its group
    const merged = [...grouped.values()].map((group) =>
        group.length > 1
            ? { ...representative(group), stops: group }
            : group[0],
    );
    return merged;
}

// Location object definition
export type Location = {
    name?: string;
    type?: string;
    coordinates: number[]; // [longitude, latitude]
};

/**
 * Check if two stations share a zone in a way that both centers are inside the others radius.
 * Both stations must lie within the given radius of each other.
 *
 * Matches:
 *      (...{Z1..Z2)...}
 * Does not match:
 *      (....Z1....) {....Z2....}
 * @param station1 First station location.
 * @param station2 Second station location.
 * @param radius   The zone radius around each station.
 * @param units    The unit for the radius ("miles","kilometers", "meters").
 * @returns        True if both stations share a zone, otherwise false.
 */
export async function checkIfStationsShareZones(
    station1: Location,
    station2: Location,
    radius: number,
    units: turf.Units,
): Promise<boolean> {
    // Convert to turf points
    const point1 = turf.point([
        station1.coordinates[0],
        station1.coordinates[1],
    ]);
    const point2 = turf.point([
        station2.coordinates[0],
        station2.coordinates[1],
    ]);

    // Distance of the 2 center points
    const d = await arcDistance(
        point1,
        point2,
        units as Parameters<typeof arcDistance>[2],
    );

    // If the distance of the 2 center points is smaller or equal of the radius, the 2 zones overlap.
    return d <= radius;
}
