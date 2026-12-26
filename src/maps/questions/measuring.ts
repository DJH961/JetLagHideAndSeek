import * as turf from "@turf/turf";
import type { Feature, MultiPolygon } from "geojson";
import _ from "lodash";
import osmtogeojson from "osmtogeojson";
import { toast } from "react-toastify";

import {
    additionalMapGeoLocations,
    hiderMode,
    mapGeoJSON,
    mapGeoLocation,
    polyGeoJSON,
    trainStations,
} from "@/lib/context";
import {
    fetchCoastline,
    findAdminBoundary,
    findPlacesInZone,
    findPlacesSpecificInZone,
    LOCATION_FIRST_TAG,
    nearestToQuestion,
    prettifyLocation,
    QuestionSpecificLocation,
    type RequestOptions,
    rethrowLoadFailure,
    throwIfAborted,
} from "@/maps/api";
import {
    arcBufferToPoint,
    arcDistance,
    connectToSeparateLines,
    groupObjects,
    holedMask,
    modifyMapData,
} from "@/maps/geo-utils";
import type {
    APILocations,
    HomeGameMeasuringQuestions,
    MeasuringQuestion,
} from "@/maps/schema";

import { createMemo } from "./memo";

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
                toast.error("No admin boundary found at this location");
                throw new Error("No boundary found");
            }

            // Store the zone name for display
            if (!(question as any).cat) {
                (question as any).cat = { adminLevel };
            }
            (question as any).cat.zoneName = zoneInfo.name;

            // Convert the polygon to its outline (the border)
            const outline = turf.polygonToLine(zoneInfo.boundary);
            // Areas with several parts give several outlines
            return outline.type === "FeatureCollection"
                ? outline.features
                : [outline];
        }
        case "coastline": {
            const bBox = turf.bbox(mapGeoJSON.get() ?? mapData);
            const coastline = turf.lineToPolygon(
                await fetchCoastline(options),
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
                        '[place=city]["population"~"^[1-9]+[0-9]{6}$"]', // The regex is faster than (if:number(t["population"])>1000000)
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
                return false;
            }

            return combinePoints(data.elements);
        }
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
            return false;
    }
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
            question.type === "coastline" && area ? turf.bbox(area) : undefined,
        geo: (question as any).geo,
        adminLevel: (question as any).cat?.adminLevel,
    });
    return buffers(key, async () => {
        const placeData = await determineMeasuringBoundary(
            question,
            options,
            mapData,
        );

        if (placeData === false || placeData === undefined) return false;

        return arcBufferToPoint(
            turf.featureCollection(placeData as any),
            question.lat,
            question.lng,
        );
    });
};

export const adjustPerMeasuring = async (
    question: MeasuringQuestion,
    mapData: any,
    options: RequestOptions = {},
) => {
    if (mapData === null) return;

    const buffer = await bufferedDeterminer(question, options, mapData);
    throwIfAborted(options.signal);

    if (buffer === false) return mapData;

    return modifyMapData(mapData, buffer, question.hiderCloser);
};

export const hiderifyMeasuring = async (
    question: MeasuringQuestion,
    options: RequestOptions = {},
) => {
    const $hiderMode = hiderMode.get();
    if ($hiderMode === false) {
        return question;
    }

    if (
        [
            "aquarium",
            "zoo",
            "theme_park",
            "peak",
            "museum",
            "hospital",
            "cinema",
            "library",
            "golf_course",
            "consulate",
            "park",
        ].includes(question.type)
    ) {
        const questionNearest = await nearestToQuestion(
            question as HomeGameMeasuringQuestions,
            options,
        );
        const hiderNearest = await nearestToQuestion(
            {
                lat: $hiderMode.latitude,
                lng: $hiderMode.longitude,
                hiderCloser: true,
                type: (question as HomeGameMeasuringQuestions).type,
                drag: false,
                color: "black",
                collapsed: false,
                hidden: false,
                answered: true,
            },
            options,
        );

        question.hiderCloser =
            questionNearest.properties.distanceToPoint >
            hiderNearest.properties.distanceToPoint;

        return question;
    }

    if (question.type === "rail-measure") {
        const stations = trainStations.get();

        if (stations.length === 0) {
            return question;
        }

        const location = turf.point([question.lng, question.lat]);

        const nearestTrainStation = turf.nearestPoint(
            location,
            turf.featureCollection(stations.map((x) => x.properties)),
        );

        const distance = await arcDistance(location, nearestTrainStation);

        const hider = turf.point([$hiderMode.longitude, $hiderMode.latitude]);

        const hiderNearest = turf.nearestPoint(
            hider,
            turf.featureCollection(stations.map((x) => x.properties)),
        );

        const hiderDistance = await arcDistance(hider, hiderNearest);

        question.hiderCloser = hiderDistance < distance;
    }

    if (question.type === "mcdonalds" || question.type === "seven11") {
        const points = await findPlacesSpecificInZone(
            question.type === "mcdonalds"
                ? QuestionSpecificLocation.McDonalds
                : QuestionSpecificLocation.Seven11,
            options,
        );

        const seeker = turf.point([question.lng, question.lat]);
        const nearest = turf.nearestPoint(seeker, points as any);

        const distance = await arcDistance(seeker, nearest, "miles");

        const hider = turf.point([$hiderMode.longitude, $hiderMode.latitude]);
        const hiderNearest = turf.nearestPoint(hider, points as any);

        const hiderDistance = await arcDistance(hider, hiderNearest, "miles");

        question.hiderCloser = hiderDistance < distance;
        return question;
    }

    const $mapGeoJSON = mapGeoJSON.get();
    if ($mapGeoJSON === null) return question;

    let feature = null;

    try {
        feature = holedMask(
            (await adjustPerMeasuring(question, $mapGeoJSON, options))!,
        );
    } catch (error) {
        rethrowLoadFailure(error);
        try {
            feature = await adjustPerMeasuring(
                question,
                {
                    type: "FeatureCollection",
                    features: [holedMask($mapGeoJSON)],
                },
                options,
            );
        } catch (retryError) {
            rethrowLoadFailure(retryError);
            return question;
        }
    }

    if (feature === null || feature === undefined) return question;

    const hiderPoint = turf.point([$hiderMode.longitude, $hiderMode.latitude]);

    if (turf.booleanPointInPolygon(hiderPoint, feature)) {
        question.hiderCloser = !question.hiderCloser;
    }

    return question;
};

export const measuringPlanningPolygon = async (
    question: MeasuringQuestion,
    options: RequestOptions = {},
) => {
    try {
        const buffered = await bufferedDeterminer(question, options);

        if (buffered === false) return false;

        return turf.polygonToLine(buffered);
    } catch (error) {
        rethrowLoadFailure(error);
        return false;
    }
};
