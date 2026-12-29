import * as turf from "@turf/turf";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import _ from "lodash";
import osmtogeojson from "osmtogeojson";
import { toast } from "react-toastify";

import { type AreaPack, inPack, noZoneReason } from "@/lib/areas";
import {
    additionalMapGeoLocations,
    mapGeoLocation,
    polyGeoJSON,
} from "@/lib/context";
import {
    findAdminBoundary,
    findPlacesInZone,
    LOCATION_FIRST_TAG,
    prettifyLocation,
    type RequestOptions,
    throwIfAborted,
} from "@/maps/api";
import { areaZonesByLetter, zonePackAt } from "@/maps/areaZones";
import { modifyMapData, safeUnion } from "@/maps/geo-utils";
import { geoSpatialVoronoi } from "@/maps/geo-utils";
import type { APILocations, MatchingQuestion } from "@/maps/schema";

import { createMemo } from "./memo";

export const findMatchingPlaces = async (
    question: MatchingQuestion,
    options: RequestOptions = {},
) => {
    switch (question.type) {
        case "airport": {
            return _.uniqBy(
                (
                    await findPlacesInZone(
                        '["aeroway"="aerodrome"]["iata"]', // Only commercial airports have IATA codes,
                        "Finding airports...",
                        "nwr",
                        "center",
                        [],
                        0,
                        options,
                    )
                ).elements,
                (feature: any) => feature.tags.iata,
            ).map((x) =>
                turf.point([
                    x.center ? x.center.lon : x.lon,
                    x.center ? x.center.lat : x.lat,
                ]),
            );
        }
        case "major-city": {
            return (
                await findPlacesInZone(
                    '[place=city]["population"~"^[1-9]+[0-9]{6}$"]', // The regex is faster than (if:number(t["population"])>1000000)
                    "Finding cities...",
                    "nwr",
                    "center",
                    [],
                    0,
                    options,
                )
            ).elements.map((x: any) =>
                turf.point([
                    x.center ? x.center.lon : x.lon,
                    x.center ? x.center.lat : x.lat,
                ]),
            );
        }
        case "custom-points": {
            return question.geo!;
        }
        case "aquarium-full":
        case "zoo-full":
        case "theme_park-full":
        case "peak-full":
        case "museum-full":
        case "hospital-full":
        case "cinema-full":
        case "library-full":
        case "golf_course-full":
        case "consulate-full":
        case "park-full": {
            const location = question.type.split("-full")[0] as APILocations;

            const data = await findPlacesInZone(
                `[${LOCATION_FIRST_TAG[location]}=${location}]`,
                `Finding ${prettifyLocation(location, true).toLowerCase()}...`,
                "nwr",
                "center",
                [],
                60,
                options,
            );

            if (data.elements.length >= 1000) {
                toast.error(
                    `Too many ${prettifyLocation(
                        location,
                        true,
                    ).toLowerCase()} found (${data.elements.length}). Please enable hiding zone mode and switch to the Large Game variation of this question.`,
                );
                return [];
            }

            return data.elements.map((x: any) =>
                turf.point([
                    x.center ? x.center.lon : x.lon,
                    x.center ? x.center.lat : x.lat,
                ]),
            );
        }
    }
};

const boundaries = createMemo<any>();

/** The area of a "yes" answer, or false when the question has no effect. */
export const determineMatchingBoundary = async (
    question: MatchingQuestion,
    options: RequestOptions = {},
): Promise<any> => {
    const { cat, geo } = question as { cat?: unknown; geo?: unknown };
    const key = JSON.stringify({
        type: question.type,
        lat: question.lat,
        lng: question.lng,
        cat,
        geo,
        entirety: polyGeoJSON.get() ?? [
            mapGeoLocation.get(),
            additionalMapGeoLocations.get(),
        ],
    });
    return boundaries(key, () => computeMatchingBoundary(question, options));
};

/** Whether the whole game area is within the pack's. */
const gameInPack = (pack: AreaPack) => {
    const drawn = polyGeoJSON.get();
    if (drawn) {
        return turf
            .coordAll(drawn)
            .every(([lng, lat]) => inPack(pack, lat, lng));
    }
    return [
        mapGeoLocation.get(),
        ...additionalMapGeoLocations
            .get()
            .filter((x) => x.added)
            .map((x) => x.location),
    ].every((x) => !!pack.country && x.properties.countrycode === pack.country);
};

const computeMatchingBoundary = async (
    question: MatchingQuestion,
    options: RequestOptions,
) => {
    let boundary;

    switch (question.type) {
        case "aquarium":
        case "zoo":
        case "theme_park":
        case "peak":
        case "museum":
        case "hospital":
        case "cinema":
        case "library":
        case "golf_course":
        case "consulate":
        case "park":
        case "same-first-letter-station":
        case "same-length-station":
        case "same-train-line":
        case "same-line":
        case "same-mode": {
            return false;
        }
        case "custom-zone": {
            // Nothing drawn yet
            if (!question.geo || question.geo.features?.length === 0) {
                return false;
            }
            boundary = question.geo;
            break;
        }
        case "zone": {
            boundary = await findAdminBoundary(
                question.lat,
                question.lng,
                question.cat.adminLevel,
                options,
            );

            if (!boundary) {
                toast.error(
                    noZoneReason(
                        question.lat,
                        question.lng,
                        question.cat.adminLevel,
                    ) ?? "No boundary found for this zone",
                );
                throw new Error("No boundary found");
            }
            break;
        }
        case "letter-zone": {
            const zone = await findAdminBoundary(
                question.lat,
                question.lng,
                question.cat.adminLevel,
                options,
            );

            if (!zone) {
                toast.error(
                    noZoneReason(
                        question.lat,
                        question.lng,
                        question.cat.adminLevel,
                    ) ?? "No boundary found for this zone",
                );
                throw new Error("No boundary found");
            }

            let englishName = zone.properties?.["name:en"];

            if (!englishName) {
                const name = zone.properties?.name;

                if (/^[a-zA-Z]$/.test(name[0])) {
                    englishName = name;
                } else {
                    toast.error("No English name found for this zone");
                    throw new Error("No English name");
                }
            }

            const letter = englishName[0].toUpperCase();

            const level = question.cat.adminLevel;
            const search = async () =>
                osmtogeojson(
                    await findPlacesInZone(
                        `[admin_level=${level}]["name:en"~"^${letter}.+"]`, // Regex is faster than filtering afterward
                        `Finding zones that start with the same letter (${letter})...`,
                        "relation",
                        "geom",
                        [`[admin_level=${level}]["name"~"^${letter}.+"]`], // Regex is faster than filtering afterward
                        0,
                        options,
                    ),
                ).features.filter(
                    (x): x is Feature<Polygon | MultiPolygon> =>
                        x.geometry &&
                        (x.geometry.type === "Polygon" ||
                            x.geometry.type === "MultiPolygon"),
                );

            const pack = zonePackAt(question.lat, question.lng);
            const known = pack?.levels?.find((x) => x.level === level);
            if (pack && known) {
                const own = await areaZonesByLetter(pack.id, level, letter);
                // A game may reach communes across the border
                const abroad =
                    known.abroad && !gameInPack(pack)
                        ? await search().catch(() => {
                              // Without a connection the own ones still count
                              options.signal?.throwIfAborted();
                              return [];
                          })
                        : [];
                boundary = safeUnion(
                    turf.featureCollection(
                        _.uniqBy([...own, ...abroad], "id"),
                    ) as any,
                );
                break;
            }

            boundary = turf.featureCollection(await search());

            // It's either simplify or crash. Technically this could be bad if someone's hiding zone was inside multiple zones, but that's unlikely.
            boundary = safeUnion(
                turf.simplify(boundary, {
                    tolerance: 0.001,
                    highQuality: true,
                    mutate: true,
                }),
            );

            break;
        }
        case "airport":
        case "major-city":
        case "aquarium-full":
        case "zoo-full":
        case "theme_park-full":
        case "peak-full":
        case "museum-full":
        case "hospital-full":
        case "cinema-full":
        case "library-full":
        case "golf_course-full":
        case "consulate-full":
        case "park-full":
        case "custom-points": {
            const data: any = await findMatchingPlaces(question, options);
            const places = Array.isArray(data)
                ? turf.featureCollection(data)
                : data;
            if (!places?.features.length) return false;

            const voronoi = geoSpatialVoronoi(places);
            const point = turf.point([question.lng, question.lat]);

            for (const feature of voronoi.features) {
                if (turf.booleanPointInPolygon(point, feature)) {
                    boundary = feature;
                    break;
                }
            }
            break;
        }
    }

    return boundary;
};

export const adjustPerMatching = async (
    question: MatchingQuestion,
    mapData: any,
    options: RequestOptions = {},
) => {
    if (mapData === null) return;

    const boundary = await determineMatchingBoundary(question, options);
    throwIfAborted(options.signal);

    if (boundary === false) {
        return mapData;
    }

    return modifyMapData(mapData, boundary, question.same);
};
