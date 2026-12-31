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
import { isEnding } from "@/lib/game/rules";
import {
    findAdminBoundary,
    findPlacesInZone,
    placeFilter,
    prettifyLocation,
    type RequestOptions,
    throwIfAborted,
} from "@/maps/api";
import { areaZonesByLetter, zonePackAt } from "@/maps/areaZones";
import { gameBox } from "@/maps/gameBox";
import { modifyMapData, safeUnion } from "@/maps/geo-utils";
import { geoSpatialVoronoi } from "@/maps/geo-utils";
import { landmassAround } from "@/maps/landmass";
import { isNatureType, natureBoundary } from "@/maps/nature";
import { regionalPoints } from "@/maps/regional";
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
        case "zoo-aquarium-full": {
            const data = await findPlacesInZone(
                '["tourism"~"^(zoo|aquarium)$"]',
                "Finding zoos and aquariums...",
                "nwr",
                "center",
                [],
                60,
                options,
            );
            return data.elements.map((x: any) =>
                turf.point([
                    x.center ? x.center.lon : x.lon,
                    x.center ? x.center.lat : x.lat,
                ]),
            );
        }
        case "custom-points": {
            return question.geo!;
        }
        case "local":
            return regionalPoints(question.local);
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
                placeFilter(location),
                `Finding ${prettifyLocation(location, true).toLowerCase()}...`,
                "nwr",
                "center",
                [],
                60,
                options,
            );

            return data.elements.map((x: any) =>
                turf.point([
                    x.center ? x.center.lon : x.lon,
                    x.center ? x.center.lat : x.lat,
                ]),
            );
        }
    }
};

/** Seven figures are enough, and hide what adding up leaves behind. */
const tidy = (value: number) => Number(value.toFixed(7));

/**
 * All places with the same degree: the digits up to `step`, without rounding.
 * 0.4 east and 0.4 west are not the same.
 */
export const degreeBand = (
    axis: "lat" | "lng",
    { lat, lng }: { lat: number; lng: number },
    step = 0.1,
) => {
    const value = axis === "lat" ? lat : lng;
    const count = Math.floor(tidy(Math.abs(value) / step));
    const ends = [tidy(count * step), tidy((count + 1) * step)];
    const [low, high] = value < 0 ? [-ends[1], -ends[0]] : ends;
    // Wide enough for any game area around the seekers
    return axis === "lat"
        ? turf.bboxPolygon([lng - 30, low, lng + 30, high])
        : turf.bboxPolygon([
              low,
              Math.max(-89, lat - 30),
              high,
              Math.min(89, lat + 30),
          ]);
};

/** More at once would be slow, and most cannot matter. */
const FIRST_PLACES = 400;

/** Where the place nearest to `at` is the nearest one. */
export const cellAround = (places: any, at: [number, number]) => {
    const point = turf.point(at);
    const all: any[] = places.features;
    const cellOf = (list: any[]) =>
        geoSpatialVoronoi(turf.featureCollection(list)).features.find((x) =>
            turf.booleanPointInPolygon(point, x),
        );
    if (all.length <= FIRST_PLACES) return cellOf(all);
    const sorted = _.sortBy(all, (x) => turf.distance(point, x));
    const used = new Set(sorted.slice(0, FIRST_PLACES));
    for (;;) {
        const cell: any = cellOf([...used]);
        if (!cell) return cell;
        // A place cuts the cell only if it is nearer to one of its corners
        const missing = new Set<any>();
        for (const corner of turf.coordAll(cell)) {
            const own = turf.distance(corner, sorted[0]);
            const nearest = _.minBy(sorted, (x) => turf.distance(corner, x));
            if (
                !used.has(nearest) &&
                turf.distance(corner, nearest!) < own - 1e-6
            ) {
                missing.add(nearest);
            }
        }
        if (missing.size === 0) return cell;
        missing.forEach((x) => used.add(x));
    }
};

const boundaries = createMemo<any>();

/** The area of a "yes" answer, or false when the question has no effect. */
export const determineMatchingBoundary = async (
    question: MatchingQuestion,
    options: RequestOptions = {},
): Promise<any> => {
    const { cat, geo, step, local } = question as {
        local?: string;
        cat?: unknown;
        geo?: unknown;
        step?: number;
    };
    const key = JSON.stringify({
        type: question.type,
        lat: question.lat,
        lng: question.lng,
        cat,
        geo,
        step,
        local,
        // Worked out within a box, which can follow a moved area
        box: isNatureType(question.type) ? gameBox(question) : undefined,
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
    // Tells which stations it can be, not where
    if (isEnding({ id: "matching", data: question })) return false;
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
        case "same-mode":
        case "street": {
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
        case "degree-lat":
        case "degree-lng": {
            boundary = degreeBand(
                question.type === "degree-lat" ? "lat" : "lng",
                question,
                question.step,
            );
            break;
        }
        case "foreign-country":
        case "elevation":
        case "ecoregion":
        case "sea":
            return natureBoundary(question.type, question, options);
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

                if (/^\p{Script=Latin}$/u.test(name[0])) {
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
        case "landmass":
            return landmassAround(question, options);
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
        case "zoo-aquarium-full":
        case "local":
        case "custom-points": {
            const data: any = await findMatchingPlaces(question, options);
            const places = Array.isArray(data)
                ? turf.featureCollection(data)
                : data;
            if (!places?.features.length) return false;

            boundary = cellAround(places, [question.lng, question.lat]);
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
