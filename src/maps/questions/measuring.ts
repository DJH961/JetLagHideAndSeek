import * as turf from "@turf/turf";
import type {
    Feature,
    LineString,
    MultiLineString,
    MultiPolygon,
} from "geojson";
import _ from "lodash";
import osmtogeojson from "osmtogeojson";
import { toast } from "react-toastify";

import { noZoneReason } from "@/lib/areas";
import {
    additionalMapGeoLocations,
    mapGeoJSON,
    mapGeoLocation,
    polyGeoJSON,
} from "@/lib/context";
import { valueOf } from "@/lib/game/rules";
import {
    fetchCoastline,
    findAdminBoundary,
    findPlacesInZone,
    MAJOR_CITY_FILTER,
    placeFilter,
    prettifyLocation,
    type RequestOptions,
    throwIfAborted,
} from "@/maps/api";
import {
    areaBorders,
    areaDivision,
    areaLands,
    zonePackAt,
} from "@/maps/areaZones";
import {
    arcBufferToPoint,
    arcDistance,
    connectToSeparateLines,
    groupObjects,
    modifyMapData,
    splitAtBorders,
} from "@/maps/geo-utils";
import { safeUnion } from "@/maps/geo-utils";
import { areMany } from "@/maps/geo-utils/areMany";
import {
    inBackground,
    splitByForeignInBackground,
    splitInBackground,
} from "@/maps/heavy";
import { closerToSea } from "@/maps/heights";
import { regionalShapes } from "@/maps/regional";
import type { APILocations, MeasuringQuestion } from "@/maps/schema";

import { createMemo, createSharedMemo } from "./memo";

export interface AdminZoneInfo {
    name: string;
    boundary: any;
}

const zoneInfos = createMemo<AdminZoneInfo | null>();

export const findAdminZoneInfo = async (
    lat: number,
    lng: number,
    adminLevel: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10,
    options: RequestOptions = {},
): Promise<AdminZoneInfo | null> =>
    zoneInfos(`${lat.toFixed(6)},${lng.toFixed(6)},${adminLevel}`, async () => {
        const boundary = await findAdminBoundary(lat, lng, adminLevel, options);

        if (!boundary) {
            return null;
        }

        const name =
            boundary.properties?.["name:en"] ??
            boundary.properties?.name ??
            "Unknown";

        return { name, boundary };
    });

const highSpeedBase = _.memoize(
    (features: Feature[]) => {
        const grouped = groupObjects(features);

        const neighbored = grouped
            .map((group) => {
                return turf.multiLineString(
                    connectToSeparateLines(
                        group
                            .filter((x) => turf.getType(x) === "LineString")
                            .map((x) => x.geometry.coordinates),
                    ),
                );
            })
            .filter((x) => x.geometry.coordinates.length > 0);

        if (neighbored.length === 0) return undefined;

        return turf.combine(
            turf.buffer(
                turf.simplify(turf.featureCollection(neighbored), {
                    tolerance: 0.001,
                }),
                0.001,
            )!,
        ).features[0];
    },
    (features) => `${JSON.stringify(features.map((x) => x.geometry))}`,
);

const combinePoints = (elements: any[]) =>
    elements.length === 0
        ? false
        : [
              turf.combine(
                  turf.featureCollection(
                      elements.map((x: any) =>
                          turf.point([
                              x.center ? x.center.lon : x.lon,
                              x.center ? x.center.lat : x.lat,
                          ]),
                      ),
                  ),
              ).features[0],
          ];

const bboxExtension = (
    bBox: [number, number, number, number],
    distance: number,
): [number, number, number, number] => {
    const buffered = turf.bbox(
        turf.buffer(turf.bboxPolygon(bBox), Math.abs(distance), {
            units: "miles",
        })!,
    );

    const originalDeltaLat = bBox[3] - bBox[1];
    const originalDeltaLng = bBox[2] - bBox[0];

    return [
        buffered[0] - originalDeltaLng,
        buffered[1] - originalDeltaLat,
        buffered[2] + originalDeltaLng,
        buffered[3] + originalDeltaLat,
    ];
};

/** The coast is only known to within a few km, and areas may end at it. */
const COAST_MARGIN_KM = 3;

/** Areas often end right at a border, and their outline is simplified here. */
const BORDER_REACH_KM = 1;

/** The pieces of the coast, or of other lines, which the game area has. */
export const coastNear = (
    coast: any,
    area: any,
    marginKm = COAST_MARGIN_KM,
): Feature<LineString>[] => {
    const wide = turf.buffer(turf.bboxPolygon(turf.bbox(area)), 10)!;
    const box = turf.bbox(wide);
    const pieces = turf
        .flatten(turf.bboxClip(coast.features?.[0] ?? coast, box))
        .features.filter(
            (x) => x.geometry.coordinates.length > 1,
        ) as Feature<LineString>[];
    if (!pieces.length) return [];
    const reach = turf.buffer(
        turf.simplify(turf.featureCollection(area.features ?? [area]) as any, {
            tolerance: 0.005,
        }),
        marginKm,
    ) as any;
    return pieces.filter((line) =>
        reach.features.some((part: any) => turf.booleanIntersects(line, part)),
    );
};

/** Named lakes, ponds, rivers and canals, and the sea; no pools or basins. */
const waters = (area: any, options: RequestOptions) =>
    waterMemo(
        // Reading thousands of corners each time would be slow
        JSON.stringify(
            polyGeoJSON.get() ?? [
                mapGeoLocation.get(),
                additionalMapGeoLocations.get(),
            ],
        ),
        () => findWaters(area, options),
    );

/** Downloads the water of the game area, so that the question is quick. */
export const prepareWaters = (options: RequestOptions) =>
    waters(polyGeoJSON.get() ?? mapGeoJSON.get(), options);

const waterMemo = createMemo<Feature<any>[] | false>(3);

const findWaters = async (area: any, options: RequestOptions) => {
    const data = await findPlacesInZone(
        '["natural"="water"]["name"]["water"!~"^(pool|fountain|reflecting_pool|basin|wastewater)$"]',
        "Finding bodies of water...",
        "nwr",
        "geom",
        ['["waterway"~"^(river|canal)$"]["name"]'],
        60,
        options,
    );
    const inland = await inBackground(
        "toFeatures",
        [data.elements],
        options.signal,
    );
    const coast = area ? coastNear(await fetchCoastline(options), area) : [];
    const all = [...inland, ...coast];
    return all.length ? all : false;
};

/** Whether the app knows the borders of all zones, not only of the pin's. */
const hasAllBorders = (
    { lat, lng }: { lat: number; lng: number },
    adminLevel: number,
) => {
    const pack = zonePackAt(lat, lng);
    // The outline of a country is its only border, but a pack may have several
    return (adminLevel > 2 || !pack?.country) &&
        pack?.levels?.some((x) => x.level === adminLevel)
        ? pack.id
        : null;
};

/**
 * The countries around, where the app knows several: a national border is then
 * as far as the next country's land. So water which is nobody's has no border,
 * yet the other shore counts. Null for all other divisions.
 */
export const landsAround = async (
    at: { lat: number; lng: number },
    adminLevel: number,
) => {
    const pack = adminLevel === 2 ? zonePackAt(at.lat, at.lng) : undefined;
    return pack && !pack.country ? await areaLands(pack.id) : null;
};

export const determineMeasuringBoundary = async (
    question: MeasuringQuestion,
    options: RequestOptions = {},
    mapData?: any,
): Promise<any> => {
    switch (question.type) {
        case "highspeed-measure-shinkansen": {
            const features = osmtogeojson(
                await findPlacesInZone(
                    "[highspeed=yes]",
                    "Finding high-speed lines...",
                    "nwr",
                    "geom",
                    [],
                    0,
                    options,
                ),
            ).features;

            const lines = highSpeedBase(features);
            return lines ? [lines] : false;
        }
        case "admin-measure": {
            const adminLevel = (question as any).cat?.adminLevel ?? 4;
            const zoneInfo = await findAdminZoneInfo(
                question.lat,
                question.lng,
                adminLevel,
                options,
            );

            if (!zoneInfo) {
                toast.error(
                    noZoneReason(question.lat, question.lng, adminLevel) ??
                        "No admin boundary found at this location",
                );
                throw new Error("No boundary found");
            }

            // Store the zone name for display
            if (!(question as any).cat) {
                (question as any).cat = { adminLevel };
            }
            (question as any).cat.zoneName = zoneInfo.name;

            const area = mapGeoJSON.get() ?? mapData;
            // One outside is not in the game
            const inGame = (lines: any[]) =>
                !area ||
                lines.some((x) => coastNear(x, area, BORDER_REACH_KM).length)
                    ? lines
                    : false;

            // The nearest border may be far from the seekers' own zone
            const own = hasAllBorders(question, adminLevel);
            if (own) return inGame([await areaBorders(own, adminLevel)]);

            // Convert the polygon to its outline (the border)
            const outline = turf.polygonToLine(zoneInfo.boundary);
            // Areas with several parts give several outlines
            return inGame(
                outline.type === "FeatureCollection"
                    ? outline.features
                    : [outline],
            );
        }
        case "coastline": {
            const area = mapGeoJSON.get() ?? mapData;
            const lines = await fetchCoastline(options);
            // One outside is not in the game
            if (area && !coastNear(lines, area).length) return false;
            const bBox = turf.bbox(area);
            const coastline = turf.lineToPolygon(
                lines,
            ) as Feature<MultiPolygon>;

            const distanceToCoastline = turf.pointToPolygonDistance(
                turf.point([question.lng, question.lat]),
                coastline,
                {
                    units: "miles",
                    method: "geodesic",
                },
            );

            return [
                turf.difference(
                    turf.featureCollection([
                        turf.bboxPolygon(bBox),
                        turf.buffer(
                            turf.bboxClip(
                                coastline,
                                bBox
                                    ? bboxExtension(
                                          bBox as any,
                                          distanceToCoastline,
                                      )
                                    : [-180, -90, 180, 90],
                            ),
                            distanceToCoastline,
                            {
                                units: "miles",
                                steps: 64,
                            },
                        )!,
                    ]),
                )!,
            ];
        }
        case "water":
            return waters(mapGeoJSON.get() ?? mapData, options);
        case "airport":
            return combinePoints(
                _.uniqBy(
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
                ),
            );
        case "city":
            return combinePoints(
                (
                    await findPlacesInZone(
                        MAJOR_CITY_FILTER,
                        "Finding cities...",
                        "nwr",
                        "center",
                        [],
                        0,
                        options,
                    )
                ).elements,
            );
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

            return combinePoints(data.elements);
        }
        case "local":
            return regionalShapes(question.local);
        case "custom-measure":
            if (!(question as any).geo?.features?.length) return false;
            return turf.combine(
                turf.featureCollection((question as any).geo.features),
            ).features;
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
        case "mcdonalds":
        case "seven11":
        case "rail-measure":
        case "sea-level":
            // Heights are about no place, see `adjustPerMeasuring`
            return false;
    }
};

/** How far outside the play area borders still count, for zones on its edge. */
const BORDER_MARGIN_KM = 5;

/**
 * Leaves out borders too far from the play area to matter, for areas too large
 * for `splitAtBorders`.
 */
export const bordersNearArea = (
    borders: Feature<MultiLineString>,
    area: any,
    lat: number,
    lng: number,
): Feature<MultiLineString> => {
    const distances = borders.geometry.coordinates.map((line) =>
        turf.pointToLineDistance([lng, lat], turf.lineString(line)),
    );
    const nearest = Math.min(...distances);
    const [west, south, east, north] = turf.bbox(
        turf.buffer(
            turf.bboxPolygon(turf.bbox(area)),
            nearest * 1.05 + BORDER_MARGIN_KM,
        )!,
    );
    return turf.multiLineString(
        borders.geometry.coordinates.filter((line, i) => {
            // The nearest one sets the distance, even for a pin far outside
            if (distances[i] <= nearest * 1.01) return true;
            const [w, s, e, n] = turf.bbox(turf.lineString(line));
            return w <= east && e >= west && s <= north && n >= south;
        }),
    );
};

const buffers = createMemo<any>();

const bufferedDeterminer = async (
    question: MeasuringQuestion,
    options: RequestOptions,
    mapData?: any,
) => {
    const area = mapGeoJSON.get() ?? mapData;
    const key = JSON.stringify({
        type: question.type,
        lat: question.lat,
        lng: question.lng,
        entirety: polyGeoJSON.get() ?? [
            mapGeoLocation.get(),
            additionalMapGeoLocations.get(),
        ],
        bbox:
            (question.type === "coastline" ||
                question.type === "admin-measure") &&
            area
                ? turf.bbox(area)
                : undefined,
        geo: (question as any).geo,
        local: (question as any).local,
        adminLevel: (question as any).cat?.adminLevel,
    });
    return buffers(key, async () => {
        const placeData = await determineMeasuringBoundary(
            question,
            options,
            mapData,
        );

        if (placeData === false || placeData === undefined) return false;

        const [first] = placeData;
        const near =
            question.type === "admin-measure" &&
            area &&
            first.geometry.type === "MultiLineString"
                ? [bordersNearArea(first, area, question.lat, question.lng)]
                : placeData;

        return arcBufferToPoint(
            turf.featureCollection(near as any),
            question.lat,
            question.lng,
        );
    });
};

const splits = createSharedMemo<
    | Awaited<ReturnType<typeof splitAtBorders>>
    | { closer: unknown; farther: unknown }
>();

/** Both answers at once; null where the general way has to do. */
const splitByBorder = async (
    question: MeasuringQuestion,
    options: RequestOptions,
    mapData: any,
) => {
    const lines: any[] | false = await determineMeasuringBoundary(
        question,
        options,
        mapData,
    );
    if (!lines) return null;
    const { lat, lng } = question;
    const { adminLevel } = (question as any).cat;
    return splits(
        mapData,
        [lat, lng, adminLevel].join(),
        async (signal) => {
            const lands = await landsAround(question, adminLevel);
            if (lands) {
                const { closer, further } = await splitByForeignInBackground(
                    lands,
                    { lat, lng },
                    safeUnion(mapData),
                    signal,
                );
                return { closer, farther: further };
            }
            let division;
            const own = hasAllBorders(question, adminLevel);
            if (own) {
                division = await areaDivision(own, adminLevel);
            } else {
                const { boundary } = (await findAdminZoneInfo(
                    lat,
                    lng,
                    adminLevel,
                    { ...options, signal },
                ))!;
                division = { zones: [boundary], outline: boundary };
            }
            const distances = await Promise.all(
                lines.map((line) =>
                    arcDistance(turf.point([lng, lat]), line, "meters"),
                ),
            );
            return splitAtBorders(
                division,
                Math.min(...distances),
                mapData,
                signal,
            );
        },
        options.signal,
    );
};

const manySplits =
    createSharedMemo<Awaited<ReturnType<typeof splitInBackground>>>();

/** Both answers at once where there are very many shapes, else null. */
const splitByMany = async (
    question: MeasuringQuestion,
    options: RequestOptions,
    mapData: any,
) => {
    const { type, lat, lng } = question;
    // These also may be few: the hider's distances are worked out this way
    const always = type === "water" || type === "local";
    if (!always && !type.endsWith("-full")) return null;
    const features = await determineMeasuringBoundary(
        question,
        options,
        mapData,
    );
    if (!features || (!always && !areMany(features))) return null;
    return manySplits(
        mapData,
        [valueOf(question), lat, lng].join(),
        (signal) =>
            splitInBackground(
                features,
                { lat, lng },
                safeUnion(mapData),
                signal,
            ),
        options.signal,
    );
};

export const adjustPerMeasuring = async (
    question: MeasuringQuestion,
    mapData: any,
    options: RequestOptions = {},
) => {
    if (mapData === null) return;

    if (question.type === "admin-measure") {
        const split = await splitByBorder(question, options, mapData);
        if (split) return question.hiderCloser ? split.closer : split.farther;
    }

    if (question.type === "sea-level") {
        const region = await closerToSea(question, options);
        throwIfAborted(options.signal);
        if (!region) return question.hiderCloser ? null : mapData;
        return modifyMapData(mapData, region, question.hiderCloser);
    }

    const many = await splitByMany(question, options, mapData);
    if (many) return question.hiderCloser ? many.closer : many.further;

    const buffer = await bufferedDeterminer(question, options, mapData);
    throwIfAborted(options.signal);

    if (buffer === false) return mapData;

    return modifyMapData(mapData, buffer, question.hiderCloser);
};
