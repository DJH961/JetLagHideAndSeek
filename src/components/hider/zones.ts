/** Which stations are still possible, and what is left of one hiding zone. */
import * as turf from "@turf/turf";
import type { Feature, FeatureCollection } from "geojson";
import type * as L from "leaflet";
import _ from "lodash";
import { toast } from "react-toastify";

import {
    animateMapMovements,
    autoZoom,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations as includeDefaultStationsAtom,
    planningModeEnabled,
    questions,
    useCustomStations as useCustomStationsAtom,
} from "@/lib/context";
import {
    BLANK_GEOJSON,
    findPlacesSpecificInZone,
    findTentacleLocations,
    nearestToQuestion,
    QuestionSpecificLocation,
    type StationCircle,
    trainLineNodeFinder,
} from "@/maps/api";
import {
    arcDistance,
    extractStationName,
    geoSpatialVoronoi,
    holedMask,
    safeUnion,
} from "@/maps/geo-utils";
import type { Units } from "@/maps/schema";
import {
    convertRadius,
    loadStations,
    searchNearbyLocations,
} from "@/maps/stations";

export const errorText = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

const questionLabel = (question: any, index: number) =>
    `question ${index + 1} (${question.id}${question.data.type ? `, ${question.data.type}` : ""})`;

/** Unanswered questions and, while planning, dragged ones don't filter. */
const isSkipped = (question: any) =>
    question.data.answered === false ||
    (planningModeEnabled.get() && question.data.drag);

export function styleStations(
    circles: StationCircle[],
    style: string,
): FeatureCollection | Feature {
    switch (style) {
        case "no-display":
            return { type: "FeatureCollection", features: [] };

        case "no-overlap":
            return safeUnion(turf.featureCollection(circles));

        case "stations":
            return turf.featureCollection(circles.map((c) => c.properties));

        default:
            return turf.featureCollection(circles);
    }
}

const assertRadius = (radius: number) => {
    if (!(radius > 0)) {
        throw new Error("Enter a hiding zone radius above 0.");
    }
};

export async function computeZones(mapData: any, signal: AbortSignal) {
    const radius = hidingRadius.get();
    const unit = hidingRadiusUnits.get();
    assertRadius(radius);

    const places = await loadStations(signal);
    const notices: string[] = [];

    const unionized = safeUnion(
        turf.simplify(mapData, {
            tolerance: 0.001,
        }),
    );

    let circles = places
        .map((place) =>
            turf.circle(turf.getCoord(place), radius, {
                steps: 32,
                units: unit,
                properties: place,
            }),
        )
        .filter(
            (circle) => !turf.booleanWithin(circle, unionized),
        ) as StationCircle[];

    for (const [index, question] of questions.get().entries()) {
        if (isSkipped(question)) continue;
        if (circles.length === 0) break;

        const label = questionLabel(question, index);
        try {
            circles = await filterZones(
                question,
                circles,
                radius,
                unit,
                signal,
                (reason) => notices.push(`Skipped ${label}: ${reason}`),
            );
        } catch (error) {
            signal.throwIfAborted();
            notices.push(
                `Could not apply ${label} to the zones: ${errorText(error)}`,
            );
        }
        signal.throwIfAborted();
    }

    return { circles, notices };
}

async function filterZones(
    question: any,
    circles: StationCircle[],
    radius: number,
    unit: Units,
    signal: AbortSignal,
    skip: (reason: string) => void,
): Promise<StationCircle[]> {
    if (
        question.id === "matching" &&
        (question.data.type === "same-first-letter-station" ||
            question.data.type === "same-length-station" ||
            question.data.type === "same-train-line")
    ) {
        const location = turf.point([question.data.lng, question.data.lat]);

        const nearestTrainStation = turf.nearestPoint(
            location,
            turf.featureCollection(circles.map((x) => x.properties)) as any,
        );

        if (question.data.type === "same-train-line") {
            // Custom-only lists don't have reliable OSM IDs
            if (
                useCustomStationsAtom.get() &&
                !includeDefaultStationsAtom.get()
            ) {
                skip("not supported with custom-only station lists.");
                return circles;
            }

            const nid = nearestTrainStation.properties.id as string | undefined;
            if (!nid || !nid.includes("/")) {
                skip("the nearest station has no OSM id.");
                return circles;
            }

            const nodes = await trainLineNodeFinder(nid, { signal });

            if (nodes.length === 0) {
                skip(
                    `no train line found for ${extractStationName(nearestTrainStation) || "the nearest station"}.`,
                );
                return circles;
            }

            return circles.filter((circle) => {
                const idProp = circle.properties.properties.id;
                if (!idProp || !idProp.includes("/")) return false;
                const id = parseInt(idProp.split("/")[1]);

                return question.data.same
                    ? nodes.includes(id)
                    : !nodes.includes(id);
            });
        }

        const englishName = extractStationName(nearestTrainStation);

        if (!englishName) {
            skip("the nearest station has no English name.");
            return circles;
        }

        if (question.data.type === "same-first-letter-station") {
            const letter = englishName[0].toUpperCase();

            return circles.filter((circle) => {
                const name = extractStationName(circle.properties);
                if (!name) return false;

                return question.data.same
                    ? name[0].toUpperCase() === letter
                    : name[0].toUpperCase() !== letter;
            });
        }

        const seekerLength = englishName.length;
        const comparison = question.data.lengthComparison;

        return circles.filter((circle) => {
            const name = extractStationName(circle.properties);
            if (!name) return false;

            if (comparison === "same") {
                return name.length === seekerLength;
            } else if (comparison === "shorter") {
                return name.length < seekerLength;
            } else if (comparison === "longer") {
                return name.length > seekerLength;
            }
            return false;
        });
    }

    if (
        question.id === "measuring" &&
        (question.data.type === "mcdonalds" || question.data.type === "seven11")
    ) {
        const points = await findPlacesSpecificInZone(
            question.data.type === "mcdonalds"
                ? QuestionSpecificLocation.McDonalds
                : QuestionSpecificLocation.Seven11,
            { signal },
        );
        if (points.features.length === 0) {
            throw new Error("no matching places found in the game area.");
        }

        const seeker = turf.point([question.data.lng, question.data.lat]);
        const distance = await arcDistance(
            seeker,
            turf.nearestPoint(seeker, points as any),
            "miles",
        );
        const margin = convertRadius(radius, unit, "miles");

        const eligible = await Promise.all(
            circles.map(async (circle) => {
                const point = turf.point(turf.getCoord(circle.properties));
                const stationDistance = await arcDistance(
                    point,
                    turf.nearestPoint(point, points as any),
                    "miles",
                );

                return question.data.hiderCloser
                    ? stationDistance < distance + margin
                    : stationDistance > distance - margin;
            }),
        );
        return circles.filter((_, index) => eligible[index]);
    }

    return circles;
}

export async function selectionProcess(
    station: any,
    map: L.Map,
    stations: any[],
    showGeoJSON: (geoJSONData: any) => void,
    $questionFinishedMapData: any,
    $hidingRadius: number,
    $hidingRadiusUnits: Units,
    signal: AbortSignal,
): Promise<string[]> {
    assertRadius($hidingRadius);
    const notices: string[] = [];

    const bbox = turf.bbox(station);

    const bounds: [[number, number], [number, number]] = [
        [bbox[1], bbox[0]],
        [bbox[3], bbox[2]],
    ];

    let mapData: any = turf.featureCollection([
        safeUnion(
            turf.featureCollection([
                ...$questionFinishedMapData.features,
                turf.mask(station),
            ]),
        ),
    ]);

    for (const [index, question] of questions.get().entries()) {
        if (isSkipped(question)) continue;

        const previousMapData = mapData;
        try {
            mapData = await narrowZone(question, mapData);
        } catch (error) {
            signal.throwIfAborted();
            mapData = previousMapData;
            notices.push(
                `Could not apply ${questionLabel(question, index)} to this zone: ${errorText(error)}`,
            );
        }
        signal.throwIfAborted();
    }

    async function narrowZone(question: any, mapData: any): Promise<any> {
        if (
            (question.id === "measuring" || question.id === "matching") &&
            (question.data.type === "aquarium" ||
                question.data.type === "zoo" ||
                question.data.type === "theme_park" ||
                question.data.type === "peak" ||
                question.data.type === "museum" ||
                question.data.type === "hospital" ||
                question.data.type === "cinema" ||
                question.data.type === "library" ||
                question.data.type === "golf_course" ||
                question.data.type === "consulate" ||
                question.data.type === "park")
        ) {
            const nearestQuestion = await nearestToQuestion(question.data, {
                signal,
            });
            signal.throwIfAborted();

            const nearby = await searchNearbyLocations<any>({
                find: async (radius) =>
                    (
                        await findTentacleLocations(
                            {
                                lat: station.properties.geometry.coordinates[1],
                                lng: station.properties.geometry.coordinates[0],
                                radius,
                                unit: "miles",
                                locationType: question.data.type,
                            },
                            "Finding matching locations to hiding zone...",
                            { signal },
                        )
                    ).features,
                distanceTo: (x) =>
                    arcDistance(
                        turf.point(turf.getCoord(x)),
                        station.properties,
                        "miles",
                    ),
                margin:
                    convertRadius($hidingRadius, $hidingRadiusUnits, "miles") *
                    2,
                unit: $hidingRadiusUnits,
                signal,
            });
            // If it doesn't have a name, it's not a valid location
            const nearestPoints = nearby.filter((x) => x.properties.name);

            if (question.id === "matching") {
                const voronoi = geoSpatialVoronoi(
                    turf.featureCollection(nearestPoints),
                );

                const correctPolygon = voronoi.features.find((feature: any) => {
                    return (
                        feature.properties.site.properties.name ===
                        nearestQuestion.properties.name
                    );
                });

                if (!correctPolygon) {
                    if (question.data.same) {
                        mapData = BLANK_GEOJSON;
                    }

                    return mapData;
                }

                if (question.data.same) {
                    mapData = safeUnion(
                        turf.featureCollection([
                            ...mapData.features,
                            turf.mask(correctPolygon),
                        ]),
                    );
                } else {
                    mapData = safeUnion(
                        turf.featureCollection([
                            ...mapData.features,
                            correctPolygon,
                        ]),
                    );
                }
            } else {
                const circles = nearestPoints.map((x) =>
                    turf.circle(
                        turf.getCoord(x),
                        nearestQuestion.properties.distanceToPoint,
                    ),
                );

                if (question.data.hiderCloser) {
                    mapData = safeUnion(
                        turf.featureCollection([
                            ...mapData.features,
                            holedMask(turf.featureCollection(circles)),
                        ]),
                    );
                } else {
                    mapData = safeUnion(
                        turf.featureCollection([
                            ...mapData.features,
                            ...circles,
                        ]),
                    );
                }
            }
        }
        if (
            question.id === "measuring" &&
            question.data.type === "rail-measure"
        ) {
            const location = turf.point([question.data.lng, question.data.lat]);

            const nearestTrainStation = turf.nearestPoint(
                location,
                turf.featureCollection(
                    stations.map((x) => x.properties.geometry),
                ),
            );

            const distance = await arcDistance(location, nearestTrainStation);

            const nearbyStations = await Promise.all(
                stations.map(
                    async (x) =>
                        (await arcDistance(
                            station.properties.geometry,
                            x.properties.geometry,
                        )) <
                        distance +
                            convertRadius(
                                $hidingRadius,
                                $hidingRadiusUnits,
                                "kilometers",
                            ),
                ),
            );
            const circles = stations
                .filter((_, index) => nearbyStations[index])
                .map((x) => turf.circle(x.properties.geometry, distance));

            if (question.data.hiderCloser) {
                mapData = safeUnion(
                    turf.featureCollection([
                        ...mapData.features,
                        holedMask(turf.featureCollection(circles)),
                    ]),
                );
            } else {
                mapData = safeUnion(
                    turf.featureCollection([...mapData.features, ...circles]),
                );
            }
        }
        if (
            question.id === "measuring" &&
            (question.data.type === "mcdonalds" ||
                question.data.type === "seven11")
        ) {
            const points = await findPlacesSpecificInZone(
                question.data.type === "mcdonalds"
                    ? QuestionSpecificLocation.McDonalds
                    : QuestionSpecificLocation.Seven11,
                { signal },
            );
            if (points.features.length === 0) {
                throw new Error("no matching places found in the game area.");
            }

            const seeker = turf.point([question.data.lng, question.data.lat]);
            const nearest = turf.nearestPoint(seeker, points as any);

            const distance = await arcDistance(seeker, nearest, "miles");

            const nearStation = await Promise.all(
                points.features.map(
                    async (x) =>
                        (await arcDistance(
                            x as any,
                            station.properties.geometry,
                            "miles",
                        )) <
                        distance +
                            convertRadius(
                                $hidingRadius,
                                $hidingRadiusUnits,
                                "miles",
                            ),
                ),
            );
            const filtered = points.features.filter(
                (_, index) => nearStation[index],
            );

            const circles = filtered.map((x) =>
                turf.circle(x as any, distance, {
                    units: "miles",
                }),
            );

            if (question.data.hiderCloser) {
                mapData = safeUnion(
                    turf.featureCollection([
                        ...mapData.features,
                        holedMask(turf.featureCollection(circles)),
                    ]),
                );
            } else {
                mapData = safeUnion(
                    turf.featureCollection([...mapData.features, ...circles]),
                );
            }
        }

        if (mapData.type !== "FeatureCollection") {
            mapData = {
                type: "FeatureCollection",
                features: [mapData],
            };
        }
        return mapData;
    }

    if (_.isEqual(mapData, BLANK_GEOJSON)) {
        toast.warning(
            "The hider cannot be in this hiding zone. This wasn't eliminated on the sidebar as its absence was caused by multiple criteria.",
        );
    }

    showGeoJSON(mapData);

    if (autoZoom.get()) {
        if (animateMapMovements.get()) {
            map?.flyToBounds(bounds);
        } else {
            map?.fitBounds(bounds);
        }
    }

    const element: HTMLDivElement | null = document.querySelector(
        `[data-station-id="${station.properties.properties.id}"]`,
    );

    if (element) {
        element.scrollIntoView({
            behavior: "smooth",
            block: "center",
        });
        element.classList.add("selected-card-background-temporary");

        setTimeout(() => {
            element.classList.remove("selected-card-background-temporary");
        }, 5000);
    }

    return notices;
}
