/** Which stations are still possible, and what is left of one hiding zone. */
import * as turf from "@turf/turf";
import type {
    Feature,
    FeatureCollection,
    MultiPolygon,
    Polygon,
} from "geojson";
import _ from "lodash";
import { toast } from "react-toastify";

import { seekersWhenAsked } from "@/lib/askedNear";
import {
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations as includeDefaultStationsAtom,
    mapGeoJSON,
    questions,
    useCustomStations as useCustomStationsAtom,
} from "@/lib/context";
import { houseRules } from "@/lib/game/ledger";
import { isEnding, regionalById } from "@/lib/game/rules";
import { INITIAL_HIDER } from "@/lib/hider";
import { nextTask } from "@/lib/nextTask";
import { questionNumber } from "@/lib/numbering";
import { curseTitle } from "@/lib/questionStyle";
import { room } from "@/lib/share/roomSession";
import { zoneRadius } from "@/lib/zoneRadius";
import { affectsArea, currentAnswerId } from "@/maps/answers";
import {
    BLANK_GEOJSON,
    findPlacesSpecificInZone,
    findTentacleLocations,
    getPlaces,
    nearestToQuestion,
    QuestionSpecificLocation,
    type StationCircle,
    type StationPlace,
    trainLineNodeFinder,
} from "@/maps/api";
import {
    type Area,
    computeQuestionArea,
    type MapArea,
    withinEdge,
} from "@/maps/engine";
import {
    allStops,
    arcDistance,
    extractStationName,
    geoSpatialVoronoi,
    holedMask,
    isNearEdge,
    safeUnion,
    zoneOutside,
    zoneWithin,
} from "@/maps/geo-utils";
import {
    determineHiderAnswer,
    hasFixedBasis,
    type HiderAnswer,
    questionHash,
} from "@/maps/hiderAnswer";
import { askedAbout, isLineQuestion } from "@/maps/lines";
import { isNone } from "@/maps/none";
import { endingOf } from "@/maps/regional";
import type { Question, Units } from "@/maps/schema";
import {
    convertRadius,
    loadStations,
    searchNearbyLocations,
} from "@/maps/stations";

import { stationOf } from "./useStationList";

export const errorText = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

const questionLabel = (question: any) =>
    curseTitle(question) ??
    `question ${questionNumber(questions.get(), question.key)} (${question.id}${question.data.type ? `, ${question.data.type}` : ""})`;

/** Unanswered questions don't filter. */
export const isSkipped = (question: any) =>
    question.data.answered === false || !!question.data.hidden;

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

/** Lines on the map may be off by less than this. */
const CLOSE_METRES = 25;

/** Longest stretch of work before the page may react. */
export const SLICE_MS = 30;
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

/** The zones of the locations for which `isLeft` holds, by station. */
export const circlesOf = (
    places: StationPlace[],
    isLeft: (place: StationPlace, stop: StationPlace) => boolean,
) =>
    regroup(
        places,
        places.flatMap((place) =>
            allStops([place])
                .filter((stop) => isLeft(place, stop))
                .map((stop) => circleOf(stop)),
        ),
    );

const circleOf = (place: StationPlace): StationCircle =>
    turf.circle(turf.getCoord(place), zoneRadius.get(), {
        steps: 32,
        units: hidingRadiusUnits.get(),
        properties: place,
    });

export type AnyQuestion = Question & { data: any };

/** Seekers this much outside the zone may still have been in it when asking. */
const NEAR_MARGIN_M = 200;

/**
 * Whether the hiders of a station with these locations may have answered from
 * their spot: only in the endgame, so with a seeker in the zone or close by.
 * Otherwise an answer is about the station itself.
 */
export const spotRule = (
    question: AnyQuestion,
    radius: number,
    unit: Units,
) => {
    if (hasFixedBasis(question)) return () => false;
    // How far the hiders are, wherever in their zone they are
    if (curseTitle(question)) return () => true;
    const { data } = question;
    const seekers = [
        question.id === "thermometer"
            ? { lat: data.latB, lng: data.lngB }
            : { lat: data.lat, lng: data.lng },
        ...seekersWhenAsked(question),
    ];
    // A curse may have made the zone smaller since then
    const reach =
        turf.convertLength(
            Math.max(radius, hidingRadius.get()),
            unit,
            "meters",
        ) + NEAR_MARGIN_M;
    const guess = sharedGuess();
    return (id: string, stops: StationPlace[]) =>
        (guess?.id === id && (data.submittedAt ?? Infinity) >= guess.at) ||
        stops.some((stop) =>
            seekers.some(
                ({ lat, lng }) =>
                    turf.distance([lng, lat], stop, { units: "meters" }) <=
                    reach,
            ),
        );
};

/** The endgame the seekers agreed on, if any. */
export const sharedGuess = () => {
    const value = room.get()?.state.records["q:endgame"]?.value as
        | { id?: string; at?: number }
        | null
        | undefined;
    return value?.id ? { id: value.id, at: value.at ?? 0 } : null;
};

/** What hiders at a location would answer, kept as long as the game area. */
const answersAt = new WeakMap<object, Map<string, HiderAnswer>>();
const NO_AREA = {};

/** False only for a clear contradiction; when in doubt a station stays. */
export const fitsAt = async (
    question: AnyQuestion,
    stop: StationPlace,
    radius: number,
    unit: Units,
    signal: AbortSignal,
) => {
    const area = mapGeoJSON.get() ?? NO_AREA;
    const kept = answersAt.get(area) ?? new Map<string, HiderAnswer>();
    answersAt.set(area, kept);
    const key = `${stop.properties.id} ${stop.geometry.coordinates} ${questionHash(question)}`;
    let answer = kept.get(key);
    if (!answer) {
        answer = await determineHiderAnswer(
            question,
            {
                ...INITIAL_HIDER,
                enabled: true,
                endgame: "off",
                station: stationOf(stop),
            },
            radius,
            unit,
            signal,
        );
        if (answer.status === "ok") kept.set(key, answer);
    }
    return (
        answer.status !== "ok" ||
        answer.closeCall ||
        answer.answerId === currentAnswerId(question)
    );
};

export async function computeZones(mapData: any, signal: AbortSignal) {
    const radius = zoneRadius.get();
    const unit = hidingRadiusUnits.get();
    assertRadius(radius);

    const places = await loadStations(signal);
    const notices: string[] = [];

    const exact = safeUnion(mapData);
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

    const answered = (questions.get() as AnyQuestion[]).filter(
        (question) => !isSkipped(question),
    );
    const whole = game && safeUnion(game);
    // What the map leaves open; the others only rule out stations
    const drawn = game ? answered.filter(affectsArea) : [];
    const rules = new Map(
        answered.map((question) => [
            question,
            spotRule(question, radius, unit),
        ]),
    );

    // Each location of a station is checked on its own: seekers don't know at
    // which one the hiders arrived
    let circles: StationCircle[] = [];
    let start = Date.now();
    const failed = new Set<string>();
    for (const station of places) {
        const stops = allStops([station]);
        const { id } = station.properties;
        const near = drawn.filter((x) => rules.get(x)!(id, stops));
        for (const place of stops) {
            if (Date.now() - start > SLICE_MS) {
                await nextTask();
                signal.throwIfAborted();
                start = Date.now();
            }
            const circle = circleOf(place);
            // The answers are about the station, unless it was the endgame
            const open = !turf.booleanPointInPolygon(place, exact);
            const gone = !open && turf.booleanWithin(circle, unionized);
            if (
                gone &&
                near.length === 0 &&
                // So near to a line only its own distance tells
                !isNearEdge(turf.getCoord(place), exact, CLOSE_METRES)
            ) {
                continue;
            }
            if (!open && drawn.length > 0) {
                try {
                    if (
                        !(await isPossible(circle, near, drawn, {
                            game: game!,
                            whole: whole!,
                            gone,
                            radius,
                            unit,
                            signal,
                        }))
                    ) {
                        continue;
                    }
                } catch (error) {
                    signal.throwIfAborted();
                    failed.add(errorText(error));
                }
            }
            circles.push(circle);
        }
    }
    failed.forEach((text) =>
        notices.push(`Some stations could not be checked: ${text}`),
    );

    for (const question of answered) {
        if (affectsArea(question)) continue;
        if (circles.length === 0) break;

        const label = questionLabel(question);
        try {
            circles = await filterZones(
                question,
                circles,
                places,
                rules.get(question)!,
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

/**
 * Whether hiders at this location may have given all the answers which shape
 * the map: each from the station, or where that is possible from one spot.
 */
const isPossible = async (
    circle: StationCircle,
    near: AnyQuestion[],
    drawn: AnyQuestion[],
    {
        game,
        whole,
        gone,
        radius,
        unit,
        signal,
    }: {
        game: MapArea;
        /** The same as one shape. */
        whole: Feature<Polygon | MultiPolygon>;
        /** Nothing of the zone is left when all answers count together. */
        gone: boolean;
        radius: number;
        unit: Units;
        signal: AbortSignal;
    },
) => {
    const edge = houseRules.get().edge;
    if (gone && edge !== "zone" && !turf.booleanIntersects(circle, whole)) {
        return false;
    }
    let zone: Area | undefined;
    for (const question of drawn) {
        if (await fitsAt(question, circle.properties, radius, unit, signal)) {
            continue;
        }
        if (!near.includes(question)) return false;
        if (!gone) continue;
        // Then it was answered from the spot, which stays where it is
        const area = await computeQuestionArea(question, game, signal);
        zone ??= withinEdge(circle as Area, game, edge);
        const left = area && zoneWithin(zone, area);
        if (!left) return false;
        zone = left;
    }
    return true;
};

/** These ask about the place of a kind closest to the hiders. */
const NEAREST_TYPES = new Set([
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
]);

/** Places are loaded this far around the stations, in one go. */
const PLACES_REACH_KM = 25;
/** For so few stations farther places are looked up one by one. */
const FEW_UNSURE = 100;

/** The ids of the locations which contradict the answer. */
const againstNearest = async (
    question: AnyQuestion,
    stops: StationPlace[],
    radius: number,
    unit: Units,
    signal: AbortSignal,
) => {
    const { data } = question;
    const [w, s, e, n] = turf.bbox(turf.featureCollection(stops));
    const dLat = PLACES_REACH_KM / 111;
    const dLng = dLat / Math.cos((n * Math.PI) / 180);
    const found = await getPlaces(
        data.type,
        [w - dLng, s - dLat, e + dLng, n + dLat],
        { signal },
    );
    const theirs = (await nearestToQuestion(data, { signal })) as any;
    const metres = (a: number[], b: number[]) =>
        turf.distance(a, b, { units: "meters" });
    const seekers = [data.lng, data.lat];
    const theirDistance = metres(seekers, theirs.geometry.coordinates);

    const against = new Set<StationPlace>();
    const unsure: StationPlace[] = [];
    let start = Date.now();
    for (const stop of stops) {
        if (Date.now() - start > SLICE_MS) {
            await nextTask();
            signal.throwIfAborted();
            start = Date.now();
        }
        const at = stop.geometry.coordinates;
        const own = _.minBy(
            found.features.map((place) => ({
                id: place.properties.id,
                away: metres(at, place.geometry.coordinates),
            })),
            "away",
        );
        if (!own || own.away > PLACES_REACH_KM * 1000) {
            unsure.push(stop);
            continue;
        }
        const close = (gap: number, compared: number) =>
            Math.abs(gap) <= Math.max(25, 0.02 * compared);
        if (question.id === "measuring") {
            if (
                !close(own.away - theirDistance, theirDistance) &&
                own.away < theirDistance !== data.hiderCloser
            ) {
                against.add(stop);
            }
            continue;
        }
        const same = own.id === theirs.properties.id;
        if (same === data.same) continue;
        const next = same
            ? Math.min(
                  ...found.features
                      .filter((x) => x.properties.id !== own.id)
                      .map((x) => metres(at, x.geometry.coordinates)),
              )
            : metres(at, theirs.geometry.coordinates);
        if (!close(next - own.away, own.away)) against.add(stop);
    }
    if (unsure.length <= FEW_UNSURE) {
        for (const stop of unsure) {
            if (!(await fitsAt(question, stop, radius, unit, signal))) {
                against.add(stop);
            }
            await nextTask();
        }
    }
    return against;
};

export async function filterZones(
    question: AnyQuestion,
    circles: StationCircle[],
    places: StationPlace[],
    mayBeSpot: ReturnType<typeof spotRule>,
    radius: number,
    unit: Units,
    signal: AbortSignal,
    skip: (reason: string) => void,
): Promise<StationCircle[]> {
    if (isNone(question)) return circles;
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
        (isEnding(question) ||
            question.data.type === "same-first-letter-station" ||
            question.data.type === "same-length-station" ||
            question.data.type === "same-train-line")
    ) {
        const location = turf.point([question.data.lng, question.data.lat]);

        // Of all stations, as on the hider's phone, not of those still left
        const nearestTrainStation = turf.nearestPoint(
            location,
            turf.featureCollection(allStops(places)) as any,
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
                const id = Number(
                    String(circle.properties.properties.id).split("/")[1],
                );
                // Not known to the map, so nobody can tell
                if (!Number.isFinite(id)) return true;
                return nodes.includes(id) === question.data.same;
            });
        }

        const englishName = extractStationName(nearestTrainStation);

        if (!englishName) {
            skip("the nearest station has no English name.");
            return circles;
        }

        if (isEnding(question)) {
            const endings =
                regionalById(question.data.local)?.question.endings ?? [];
            const ending = endingOf(englishName, endings);
            return circles.filter((circle) => {
                const name = extractStationName(circle.properties);
                if (!name) return true;
                return (
                    (endingOf(name, endings) === ending) === question.data.same
                );
            });
        }

        if (question.data.type === "same-first-letter-station") {
            const letter = englishName[0].toUpperCase();

            return circles.filter((circle) => {
                const name = extractStationName(circle.properties);
                // Without a name its hiders could not have answered
                if (!name) return true;

                return question.data.same
                    ? name[0].toUpperCase() === letter
                    : name[0].toUpperCase() !== letter;
            });
        }

        const seekerLength = englishName.length;
        const { same, lengthComparison: comparison } = question.data;

        return circles.filter((circle) => {
            const name = extractStationName(circle.properties);
            if (!name) return true;

            if (!comparison || comparison === "same") {
                return (
                    (name.length === seekerLength) ===
                    (comparison ? true : same)
                );
            } else if (comparison === "shorter") {
                return name.length < seekerLength;
            }
            return name.length > seekerLength;
        });
    }

    // Every station is at a station, so this tells nothing about which one
    if (question.data.type === "rail-measure") return circles;

    const owners = new Map(
        places.flatMap((place) =>
            allStops([place]).map((stop) => [stop, place] as const),
        ),
    );
    const spot = _.memoize((place: StationPlace) =>
        mayBeSpot(place.properties.id, allStops([place])),
    );
    /** Answered from the station, so its own place has to fit. */
    const fromStation = circles.filter((circle) => {
        const owner = owners.get(circle.properties);
        return owner && !spot(owner);
    });

    if (NEAREST_TYPES.has(question.data.type)) {
        if (fromStation.length === 0) return circles;
        const against = await againstNearest(
            question,
            fromStation.map((x) => x.properties),
            radius,
            unit,
            signal,
        );
        return circles.filter((x) => !against.has(x.properties));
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
        const zone = convertRadius(radius, unit, "miles");
        const close = Math.max(
            turf.convertLength(25, "meters", "miles"),
            0.02 * distance,
        );
        const exactly = new Set(fromStation);

        const eligible = await Promise.all(
            circles.map(async (circle) => {
                const margin = exactly.has(circle) ? close : zone;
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
    stations: any[],
    showGeoJSON: (geoJSONData: any) => void,
    $questionFinishedMapData: any,
    $zoneRadius: number,
    $hidingRadiusUnits: Units,
    signal: AbortSignal,
): Promise<string[]> {
    assertRadius($zoneRadius);
    const notices: string[] = [];

    const points = allStops(stations.map((x) => x.properties));
    // Places count from every location of this station
    const spread = spreadOf(station);

    const open = zoneOutside(station, $questionFinishedMapData.features);
    let mapData: any = open
        ? turf.featureCollection([holedMask(open)!])
        : BLANK_GEOJSON;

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

/** The locations which fit this answer, for a question about stations only. */
export const stopsFitting = async (
    question: Question,
    stops: StationPlace[],
    signal: AbortSignal,
) => {
    const radius = zoneRadius.get();
    const unit = hidingRadiusUnits.get();
    const found = await filterZones(
        question as AnyQuestion,
        stops.map((place) => ({ properties: place }) as StationCircle),
        await loadStations(signal),
        spotRule(question as AnyQuestion, radius, unit),
        radius,
        unit,
        signal,
        () => {},
    );
    return found.map((x) => x.properties);
};
