/** Which stations are still possible, and what is left of one hiding zone. */
import * as turf from "@turf/turf";
import type {
    Feature,
    FeatureCollection,
    MultiPolygon,
    Polygon,
} from "geojson";
import type * as L from "leaflet";
import _ from "lodash";
import { toast } from "react-toastify";

import {
    animateMapMovements,
    autoZoom,
    hidingRadiusUnits,
    includeDefaultStations as includeDefaultStationsAtom,
    mapGeoJSON,
    questions,
    useCustomStations as useCustomStationsAtom,
} from "@/lib/context";
import { houseRules } from "@/lib/game/ledger";
import { nextTask } from "@/lib/nextTask";
import { questionNumber } from "@/lib/numbering";
import { zoneRadius } from "@/lib/zoneRadius";
import {
    BLANK_GEOJSON,
    findPlacesSpecificInZone,
    findTentacleLocations,
    nearestToQuestion,
    QuestionSpecificLocation,
    type StationCircle,
    type StationPlace,
    trainLineNodeFinder,
} from "@/maps/api";
import type { MapArea } from "@/maps/engine";
import {
    allStops,
    arcDistance,
    extractStationName,
    geoSpatialVoronoi,
    holedMask,
    safeUnion,
} from "@/maps/geo-utils";
import { askedAbout, isLineQuestion } from "@/maps/lines";
import type { Units } from "@/maps/schema";
import {
    convertRadius,
    loadStations,
    searchNearbyLocations,
} from "@/maps/stations";

export const errorText = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

const questionLabel = (question: any) =>
    `question ${questionNumber(questions.get(), question.key)} (${question.id}${question.data.type ? `, ${question.data.type}` : ""})`;

/** Unanswered questions don't filter. */
const isSkipped = (question: any) => question.data.answered === false;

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

/** Longest stretch of work before the page may react. */
const SLICE_MS = 30;
/** Between two steps the page may react. */
const UNION_AT_ONCE = 6;

/**
 * The outline around all circles. For hundreds of them this takes seconds, so
 * neighbours are joined first, a few at a time.
 */
export const unionInSteps = async (
    circles: StationCircle[],
    signal: AbortSignal,
): Promise<Feature<Polygon | MultiPolygon> | null> => {
    let parts: Feature<Polygon | MultiPolygon>[] = _.sortBy(
        circles,
        (x) => x.properties.geometry.coordinates[0],
    );
    while (parts.length > 1) {
        const joined: typeof parts = [];
        for (const some of _.chunk(parts, UNION_AT_ONCE)) {
            joined.push(safeUnion(turf.featureCollection(some)));
            await nextTask();
            signal.throwIfAborted();
        }
        parts = joined;
    }
    return parts[0] ?? null;
};

const assertRadius = (radius: number) => {
    if (!(radius > 0)) {
        throw new Error("Enter a hiding zone radius above 0.");
    }
};

/** Stations of which a location is left, with only those locations. */
const regroup = (places: StationPlace[], circles: StationCircle[]) => {
    const left = new Map(circles.map((x) => [x.properties, x]));
    return places.flatMap((place): StationCircle[] => {
        const zones = (place.stops ?? [place]).flatMap(
            (stop) => left.get(stop) ?? [],
        );
        if (zones.length === 0) return [];
        const stops = zones.map((x) => x.properties);
        const shown =
            stops.find((x) => x.properties.id === place.properties.id) ??
            stops[0];
        const zone =
            zones.length === 1
                ? zones[0]
                : turf.union(turf.featureCollection(zones))!;
        return [
            {
                ...zone,
                // The id stays, as disabled stations are remembered by it
                properties: {
                    ...place,
                    geometry: shown.geometry,
                    stops: stops.length > 1 ? stops : undefined,
                },
            },
        ];
    });
};

export async function computeZones(mapData: any, signal: AbortSignal) {
    const radius = zoneRadius.get();
    const unit = hidingRadiusUnits.get();
    assertRadius(radius);

    const places = await loadStations(signal);
    const notices: string[] = [];

    let unionized = safeUnion(
        turf.simplify(mapData, {
            tolerance: 0.001,
        }),
    );
    const game = mapGeoJSON.get() as MapArea | null;
    // Off the map counts as open, so a zone across the edge stays
    if (houseRules.get().edge === "zone" && game) {
        unionized =
            (turf.intersect(
                turf.featureCollection([unionized, safeUnion(game)]),
            ) as typeof unionized) ?? unionized;
    }

    // Each location of a station is checked on its own: seekers don't know at
    // which one the hiders arrived
    let circles: StationCircle[] = [];
    let start = Date.now();
    for (const place of allStops(places)) {
        if (Date.now() - start > SLICE_MS) {
            await nextTask();
            signal.throwIfAborted();
            start = Date.now();
        }
        const circle = turf.circle(turf.getCoord(place), radius, {
            steps: 32,
            units: unit,
            properties: place,
        });
        if (!turf.booleanWithin(circle, unionized)) circles.push(circle);
    }

    for (const question of questions.get()) {
        if (isSkipped(question)) continue;
        if (circles.length === 0) break;

        const label = questionLabel(question);
        try {
            circles = await filterZones(
                question,
                circles,
                places,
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

    return { circles: regroup(places, circles), notices };
}

async function filterZones(
    question: any,
    circles: StationCircle[],
    places: StationPlace[],
    radius: number,
    unit: Units,
    signal: AbortSignal,
    skip: (reason: string) => void,
): Promise<StationCircle[]> {
    if (isLineQuestion(question)) {
        const asked = await askedAbout(places, question.data, signal);
        if (!asked) {
            skip(question.data.line ? "line not found." : "no line chosen.");
            return circles;
        }
        return circles.filter(
            (circle) =>
                asked.stops.has(circle.properties.properties.id) ===
                question.data.same,
        );
    }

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

/** How far a station's locations lie from it, in miles. */
export const spreadOf = (station: any) =>
    Math.max(
        0,
        ...(station.properties.stops ?? []).map((stop: StationPlace) =>
            turf.distance(stop, station.properties, { units: "miles" }),
        ),
    );

/**
 * Adds what one question rules out around this station to `mapData`, the
 * eliminated area. For the types which leave the map itself alone.
 */
export async function narrowZone(
    question: any,
    mapData: any,
    {
        station,
        points,
        spread,
        radius,
        unit,
        signal,
    }: {
        station: any;
        /** Every location of every station. */
        points: StationPlace[];
        spread: number;
        radius: number;
        unit: Units;
        signal: AbortSignal;
    },
): Promise<any> {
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
            margin: convertRadius(radius, unit, "miles") * 2 + spread,
            unit: unit,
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
                    turf.featureCollection([...mapData.features, ...circles]),
                );
            }
        }
    }
    if (question.id === "measuring" && question.data.type === "rail-measure") {
        const location = turf.point([question.data.lng, question.data.lat]);

        const nearestTrainStation = turf.nearestPoint(
            location,
            turf.featureCollection(points),
        );

        const distance = await arcDistance(location, nearestTrainStation);

        const nearbyStations = await Promise.all(
            points.map(
                async (x) =>
                    (await arcDistance(
                        station.properties.geometry,
                        x.geometry,
                    )) <
                    distance +
                        convertRadius(spread, "miles", "kilometers") +
                        convertRadius(radius, unit, "kilometers"),
            ),
        );
        const circles = points
            .filter((_, index) => nearbyStations[index])
            .map((x) => turf.circle(x.geometry, distance));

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
                    distance + convertRadius(radius, unit, "miles"),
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

export async function selectionProcess(
    station: any,
    map: L.Map,
    stations: any[],
    showGeoJSON: (geoJSONData: any) => void,
    $questionFinishedMapData: any,
    $zoneRadius: number,
    $hidingRadiusUnits: Units,
    signal: AbortSignal,
    /** Keeps the zone within the part of the map which is not covered. */
    visible: L.FitBoundsOptions = {},
): Promise<string[]> {
    assertRadius($zoneRadius);
    const notices: string[] = [];

    const points = allStops(stations.map((x) => x.properties));
    // Places count from every location of this station
    const spread = spreadOf(station);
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

    for (const question of questions.get()) {
        if (isSkipped(question)) continue;

        const previousMapData = mapData;
        try {
            mapData = await narrowZone(question, mapData, {
                station,
                points,
                spread,
                radius: $zoneRadius,
                unit: $hidingRadiusUnits,
                signal,
            });
        } catch (error) {
            signal.throwIfAborted();
            mapData = previousMapData;
            notices.push(
                `Could not apply ${questionLabel(question)} to this zone: ${errorText(error)}`,
            );
        }
        signal.throwIfAborted();
    }

    if (_.isEqual(mapData, BLANK_GEOJSON)) {
        toast.warning(
            "The hider cannot be in this hiding zone. This wasn't eliminated on the sidebar as its absence was caused by multiple criteria.",
        );
    }

    showGeoJSON(mapData);

    if (autoZoom.get()) {
        if (animateMapMovements.get()) {
            map?.flyToBounds(bounds, visible);
        } else {
            map?.fitBounds(bounds, visible);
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
