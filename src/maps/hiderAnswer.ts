import * as turf from "@turf/turf";
import type { Feature, FeatureCollection } from "geojson";

import { noZoneReason, zoneNoun } from "@/lib/areas";
import { defaultUnit } from "@/lib/context";
import { edition, EDITIONS, formatDistance } from "@/lib/edition";
import { isEnding, regionalById } from "@/lib/game/rules";
import type { HiderBasis, HiderState } from "@/lib/hider";

import { answerChoices, currentAnswerId } from "./answers";
import { throwIfAborted } from "./api/abort";
import {
    fetchCoastline,
    findAdminBoundary,
    findPlacesSpecificInZone,
    trainLineNodeFinder,
} from "./api/overpass";
import { findTentacleLocations, nearestToQuestion } from "./api/places";
import { QuestionSpecificLocation } from "./api/types";
import { allStops, arcDistance, extractStationName } from "./geo-utils";
import { areMany } from "./geo-utils/areMany";
import { valueAt } from "./grid";
import { metresInBackground, metresToForeignInBackground } from "./heavy";
import { heightAt } from "./heights";
import { askedAbout, isLineQuestion, linesAt, lineText } from "./lines";
import { incompleteIn, metroAround, nearestLines } from "./metro";
import { isNatureType, natureName } from "./nature";
import { canBeNone } from "./none";
import {
    determineMatchingBoundary,
    findMatchingPlaces,
} from "./questions/matching";
import { determineMeasuringBoundary, landsAround } from "./questions/measuring";
import { hasNone } from "./questions/none";
import { tentaclePartition } from "./questions/tentacles";
import { endingOf, regionalPoints } from "./regional";
import type { Question, Units } from "./schema";
import { loadStations } from "./stations";
import { compareWeather, isWhole, METRICS, weatherText } from "./weather";

export type HiderAnswer =
    | {
          status: "ok";
          answerId: string;
          label: string;
          patch: Record<string, unknown>;
          basis: HiderBasis;
          /** One sentence with the numbers behind the answer. */
          reason: string;
          /** A slightly different position would change the answer. */
          closeCall: boolean;
      }
    | { status: "unknown"; basis: HiderBasis; message: string };

type LatLng = { lat: number; lng: number };

/** Uses the same sphere as the circles drawn around stations. */
export const isInHidingZone = (
    point: LatLng,
    station: LatLng,
    radius: number,
    unit: Units,
) =>
    turf.distance([point.lng, point.lat], [station.lng, station.lat], {
        units: unit,
    }) <= radius;

/** True when no part of the station's hiding zone is left in the area. */
export const isStationRuledOut = (
    station: LatLng,
    remainingArea: Parameters<typeof turf.booleanPointInPolygon>[1] | null,
    radius: number,
    unit: Units,
) => {
    if (remainingArea === null) return true;
    const zone = turf.circle([station.lng, station.lat], radius, {
        units: unit,
        steps: 64,
    });
    return (
        turf.intersect(turf.featureCollection([zone, remainingArea as any])) ===
        null
    );
};

/** These ask about the hider's station itself, wherever the hider is. */
const STATION_NAME_TYPES = new Set([
    "same-first-letter-station",
    "same-length-station",
    "same-train-line",
    "same-line",
    "same-mode",
]);

const isStationQuestion = (question: Question) =>
    (question.id === "matching" &&
        STATION_NAME_TYPES.has(question.data.type)) ||
    isEnding(question);

/** Whether the seekers say they asked inside the zone of this location. */
export const isPinInZone = (
    question: Question,
    location: LatLng,
    radius: number,
    unit: Units,
) => {
    const data = question.data as any;
    const seekers =
        question.id === "thermometer"
            ? { lat: data.latB, lng: data.lngB }
            : { lat: data.lat, lng: data.lng };
    return isInHidingZone(seekers, location, radius, unit);
};

/**
 * The rule without any choice made: a question asked from inside the hiding
 * zone of one of these locations (thermometer: where it ended) is endgame.
 */
export const automaticBasis = (
    question: Question,
    locations: LatLng[],
    radius: number,
    unit: Units,
): HiderBasis => {
    if (isStationQuestion(question)) return "station";
    return locations.some((x) => isPinInZone(question, x, radius, unit))
        ? "spot"
        : "station";
};

/** True when the answer is about the station, wherever the hider is. */
export const hasFixedBasis = (question: Question) =>
    isStationQuestion(question);

/** When a question was asked; now if nothing tells. */
export const askedAt = (question: Question, hiderState: HiderState) =>
    (question.data as { submittedAt?: number }).submittedAt ??
    hiderState.seenAt?.[question.key] ??
    Infinity;

/** What counts is the state when it was asked, not when it is answered. */
export const inEndgameAt = (hiderState: HiderState, at: number) =>
    (hiderState.endgameSpans ?? []).some(({ from, to }) =>
        at === Infinity ? to === null : at >= from && (to === null || at < to),
    );

/**
 * A question with its pin inside the zone counts as one of the endgame, also
 * while none runs here: the app may not have seen the seekers come.
 */
export const asksInZone = (
    question: Question,
    { station }: HiderState,
    radius?: number,
    unit?: Units,
) =>
    !!station &&
    radius !== undefined &&
    unit !== undefined &&
    automaticBasis(question, [station], radius, unit) === "spot";

export const determineBasis = (
    question: Question,
    hiderState: HiderState,
    radius?: number,
    unit?: Units,
): HiderBasis => {
    if (isStationQuestion(question)) return "station";

    const override = hiderState.basisOverrides[question.key];
    if (override) return override;
    if (hiderState.endgame === "on") return "spot";
    if (hiderState.endgame === "off" || !hiderState.station) return "station";

    return inEndgameAt(hiderState, askedAt(question, hiderState)) ||
        asksInZone(question, hiderState, radius, unit)
        ? "spot"
        : "station";
};

const IGNORED_FIELDS = new Set([
    "color",
    "colorA",
    "colorB",
    "collapsed",
    "pinHidden",
    "pinLocked",
    "drag",
    "hidden",
    "zoneName",
    // The answer itself
    "answered",
    "submittedAt",
    "within",
    "warmer",
    "same",
    "lengthComparison",
    "none",
    "hiderCloser",
    "higher",
    "location",
]);

/** Changes when, and only when, a question needs a new answer. */
export const questionHash = (question: Question) =>
    JSON.stringify([question.id, question.data], (key, value) => {
        if (IGNORED_FIELDS.has(key)) return undefined;
        if (value && typeof value === "object" && !Array.isArray(value)) {
            return Object.fromEntries(
                Object.keys(value)
                    .sort()
                    .map((k) => [k, value[k]]),
            );
        }
        return value;
    });

/** A reason to give no answer, worded for the hider. */
class Unanswerable extends Error {}

/** A hider in no zone of a pack's level has no truthful answer. */
const requireZone = async (
    point: { lat: number; lng: number },
    level: any,
    signal?: AbortSignal,
) => {
    const reason = noZoneReason(point.lat, point.lng, level);
    if (!reason) return;
    const zone = await findAdminBoundary(point.lat, point.lng, level, {
        signal,
    });
    // The level was the seekers' choice
    if (!zone) {
        throw new Unanswerable(
            reason.replace(" Choose another zone level.", ""),
        );
    }
};

interface Result {
    answerId: string;
    reason: string;
    closeCall: boolean;
}

/** Whether a difference of `gap` is too small to rely on. */
const isClose = (gap: number, compared: number, unit: Units) =>
    Math.abs(gap) <=
    Math.max(turf.convertLength(25, "meters", unit), 0.02 * Math.abs(compared));

const show = (value: number, unit: Units) =>
    formatDistance({ value: Math.abs(value), unit });

const displayUnit = (): Units => {
    const chosen = edition.get();
    return chosen ? EDITIONS[chosen].defaultUnit : defaultUnit.get();
};

const typeName = (type: string) =>
    type.replace(/-full$/, "").replace(/[_-]/g, " ");

const toFeatures = (data: any): Feature<any>[] =>
    Array.isArray(data) ? data : (data?.features ?? []);

const distanceBetween = (a: LatLng, b: number[], unit: Units) =>
    turf.distance([a.lng, a.lat], b, { units: unit });

/** Distance to the closest of several shapes, as used to draw the areas. */
const distanceToFeatures = async (
    point: LatLng,
    features: Feature<any>[],
    unit: Units,
) => {
    if (
        areMany(features) ||
        features.some((x) => /Polygon/.test(x.geometry.type))
    ) {
        return turf.convertLength(
            (await metresInBackground(features, [point]))[0],
            "meters",
            unit,
        );
    }
    const from = turf.point([point.lng, point.lat]);
    return Math.min(
        ...(await Promise.all(
            features.map((feature) => arcDistance(from, feature, unit)),
        )),
    );
};

interface Context {
    point: LatLng;
    basis: HiderBasis;
    hiderState: HiderState;
    signal?: AbortSignal;
}

const subject = (basis: HiderBasis) =>
    basis === "station" ? "Your station is" : "You are";

const determineRadius = async (
    question: Question & { id: "radius" },
    { point, basis }: Context,
): Promise<Result> => {
    const { lat, lng, radius, unit } = question.data;
    const distance = await distanceToFeatures(
        point,
        [turf.point([lng!, lat!])],
        unit,
    );
    return {
        answerId: distance <= radius ? "yes" : "no",
        reason: `${subject(basis)} ${show(distance, unit)} away, radius ${show(radius, unit)}.`,
        closeCall: isClose(distance - radius, radius, unit),
    };
};

const determineThermometer = (
    question: Question & { id: "thermometer" },
    { point, basis }: Context,
): Result => {
    const unit = displayUnit();
    const { latA, lngA, latB, lngB } = question.data;
    const start = distanceBetween(point, [lngA!, latA!], unit);
    const end = distanceBetween(point, [lngB!, latB!], unit);
    return {
        answerId: end < start ? "warmer" : "colder",
        reason: `${subject(basis)} ${show(end, unit)} from the end and ${show(start, unit)} from the start.`,
        closeCall: isClose(end - start, start, unit),
    };
};

/** The metro line nearest to a hider who is within reach. */
const determineMetro = async (
    question: Question & { id: "tentacles" },
    {
        point,
        nearEdge,
        signal,
    }: Pick<Context, "point" | "signal"> & { nearEdge: boolean },
): Promise<Result> => {
    const { radius, unit } = question.data;
    const net = await metroAround(question.data, { signal });
    const missing = incompleteIn(net);
    if (missing.length) {
        throw new Unanswerable(
            `The map lacks part of the track of ${missing.join(", ")}. Check a transit map and answer by hand.`,
        );
    }
    const nearest = nearestLines(net, point);
    if (!nearest) {
        return {
            answerId: "none",
            reason: `The map has no metro line within ${show(radius, unit)} of the seekers in the game area.`,
            closeCall: false,
        };
    }
    const { lines } = nearest;
    const [away, next] = [nearest.metres, nearest.nextMetres].map((x) =>
        turf.convertLength(x, "meters", unit),
    );
    // On shared track every one of its lines is right, so an answer stays
    const standing = currentAnswerId(question);
    const line = lines.find((x) => x.id === standing) ?? lines[0];
    return {
        answerId: line.id,
        reason:
            lines.length > 1
                ? `${lines.map((x) => x.name).join(", ")} share the closest track, ${show(away, unit)} away. Each of them is right.`
                : `The track of ${line.name} is closest at ${show(away, unit)}.`,
        closeCall:
            nearEdge || lines.length > 1 || isClose(next - away, away, unit),
    };
};

const determineTentacles = async (
    question: Question & { id: "tentacles" },
    { point, basis, signal }: Context,
): Promise<Result> => {
    const { lat, lng, radius, unit } = question.data;
    const fromSeekers = await distanceToFeatures(
        point,
        [turf.point([lng!, lat!])],
        unit,
    );
    const nearEdge = isClose(fromSeekers - radius, radius, unit);
    if (question.data.locationType === "metro" && fromSeekers <= radius) {
        return determineMetro(question, { point, nearEdge, signal });
    }
    const { points } =
        question.data.locationType === "metro"
            ? { points: turf.featureCollection([]) as any }
            : await tentaclePartition(question.data, { signal });

    if (fromSeekers > radius || points.features.length === 0) {
        return {
            answerId: "none",
            reason:
                fromSeekers > radius
                    ? `${subject(basis)} ${show(fromSeekers, unit)} from the seekers, reach ${show(radius, unit)}.`
                    : `There is no such place within ${show(radius, unit)} of the seekers.`,
            closeCall: fromSeekers > radius && nearEdge,
        };
    }

    const ranked = points.features
        .map((place: any) => ({
            place,
            distance: distanceBetween(point, place.geometry.coordinates, unit),
        }))
        .sort((a: any, b: any) => a.distance - b.distance);
    const [first, second] = ranked;
    const answers = await answerChoices(question, signal);
    // Matched by position, as custom places may have no id
    const answer = answers.find(
        (x) =>
            (x.patch.location as any)?.geometry?.coordinates.join() ===
            first.place.geometry.coordinates.join(),
    )!;

    return {
        answerId: answer.id,
        reason: `${answer.label} is closest at ${show(first.distance, unit)}.`,
        closeCall:
            nearEdge ||
            (second !== undefined &&
                isClose(
                    second.distance - first.distance,
                    first.distance,
                    unit,
                )),
    };
};

const stationList = async (signal?: AbortSignal) => {
    const stations = allStops(await loadStations(signal));
    if (stations.length === 0) {
        throw new Unanswerable("No train stations were found.");
    }
    return stations;
};

/** Can the seekers' line, or one of its group, reach the hider's station? */
const determineLine = async (
    question: Question & { id: "matching" },
    { hiderState, signal }: Context,
): Promise<Result> => {
    const own = hiderState.station!;
    const data = question.data as { type: string; line?: string };
    if (!data.line) throw new Unanswerable("The seekers chose no line.");

    // With all stops of a station together, as on the seekers' map
    const places = await loadStations(signal);
    const place = places.find((x) =>
        allStops([x]).some((stop) => stop.properties.id === own.id),
    );
    if (!place) {
        throw new Unanswerable("Your station is not in the list of stations.");
    }
    const asked = await askedAbout(places, data, signal);
    if (!asked) throw new Unanswerable("This line was not found.");
    const same = asked.stops.has(own.id);
    const text = lineText(data);
    const found = linesAt(asked.lines, place).map((x) => x.ref);
    const reason =
        data.type === "same-mode"
            ? `${same ? `${text} stops` : `No ${text.toLowerCase()} stops`} at ${own.name}.`
            : !same
              ? `${text} ${data.type === "same-line" ? "does" : "do"} not stop at ${own.name}.`
              : `${data.type === "same-line" ? text : `${text.split(" ")[0]} ${found.join(", ")}`} ${found.length > 1 ? "stop" : "stops"} at ${own.name}.`;
    return {
        closeCall: false,
        answerId: same ? "same" : "different",
        reason: same ? `${reason} It counts whichever line you took.` : reason,
    };
};

const determineStationName = async (
    question: Question & { id: "matching" },
    { hiderState, signal }: Context,
): Promise<Result> => {
    const station = hiderState.station!;
    const { lat, lng, type } = question.data;
    const seekers = turf.nearestPoint(
        turf.point([lng!, lat!]),
        turf.featureCollection(await stationList(signal)),
    ) as any;
    const theirs: string | undefined = extractStationName(seekers);
    const sure = { closeCall: false };

    if (type === "same-train-line") {
        const seekerId: string | undefined = seekers.properties.id;
        const ownId = Number(station.id.split("/")[1]);
        if (!seekerId?.includes("/") || !Number.isFinite(ownId)) {
            throw new Unanswerable(
                "Train lines are only known for OpenStreetMap stations.",
            );
        }
        const nodes = await trainLineNodeFinder(seekerId, { signal });
        if (nodes.length === 0) {
            throw new Unanswerable(
                `No train line was found for ${theirs || "the seekers' station"}.`,
            );
        }
        const same = nodes.includes(ownId);
        return {
            ...sure,
            answerId: same ? "same" : "different",
            reason: `${station.name} is ${same ? "" : "not "}on a train line of ${theirs || "the seekers' station"}.`,
        };
    }

    if (!theirs || !station.name) {
        throw new Unanswerable("One of the two stations has no name.");
    }

    if (type === "same-first-letter-station") {
        const same = station.name[0].toUpperCase() === theirs[0].toUpperCase();
        return {
            ...sure,
            answerId: same ? "same" : "different",
            reason: `${station.name} starts with ${station.name[0].toUpperCase()}, ${theirs} with ${theirs[0].toUpperCase()}.`,
        };
    }

    if (type === "local") {
        const endings =
            regionalById(question.data.local)?.question.endings ?? [];
        const [ownEnd, theirEnd] = [station.name, theirs].map((x) =>
            endingOf(x, endings),
        );
        const text = (name: string, end: string | null) =>
            end ? `${name} ends in -${end}` : `${name} has no ending listed`;
        const same = ownEnd === theirEnd;
        return {
            ...sure,
            answerId: same ? "same" : "different",
            reason: `${text(station.name, ownEnd)}, ${text(theirs, theirEnd)}.`,
        };
    }

    const own = station.name.length;
    return {
        ...sure,
        answerId:
            own === theirs.length
                ? "same"
                : !(question.data as any).lengthComparison
                  ? "different"
                  : own < theirs.length
                    ? "shorter"
                    : "longer",
        reason: `${station.name} has ${own} characters, ${theirs} has ${theirs.length}.`,
    };
};

/** Matching and measuring against the nearest place of one kind. */
const determineNearestPlace = async (
    question: Question & { id: "matching" | "measuring" },
    { point, signal }: Context,
): Promise<Result> => {
    const unit = displayUnit();
    const data = question.data as any;
    const seekers = { lat: data.lat, lng: data.lng };
    const theirs = await nearestToQuestion(data, { signal });
    const own = await nearestToQuestion({ ...data, ...point }, { signal });
    const ownDistance = await distanceToFeatures(point, [own], unit);
    const closest = `${own.properties.name} is closest at ${show(ownDistance, unit)}`;

    if (question.id === "measuring") {
        const theirDistance = await distanceToFeatures(seekers, [theirs], unit);
        return {
            answerId: ownDistance < theirDistance ? "closer" : "further",
            reason: `${closest}, the seekers are ${show(theirDistance, unit)} from theirs.`,
            closeCall: isClose(
                ownDistance - theirDistance,
                theirDistance,
                unit,
            ),
        };
    }

    const same = own.properties.id === theirs.properties.id;
    let closeCall = false;
    if (same) {
        // Is another one nearly as close?
        const reach =
            ownDistance +
            Math.max(
                turf.convertLength(25, "meters", unit),
                0.02 * ownDistance,
            );
        try {
            const nearby = await findTentacleLocations(
                { ...point, radius: reach, unit, locationType: data.type },
                "Finding matching locations...",
                { signal },
            );
            closeCall = nearby.features.length > 1;
        } catch {
            // Only the hint is missing; the answer itself is known
            throwIfAborted(signal);
        }
    } else {
        const other = await distanceToFeatures(point, [theirs], unit);
        closeCall = isClose(other - ownDistance, ownDistance, unit);
    }

    return {
        answerId: same ? "same" : "different",
        reason: same
            ? `${closest}, the same as the seekers'.`
            : `${closest}, the seekers' is ${theirs.properties.name}.`,
        closeCall,
    };
};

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

const noneOf = (name: string): Result => ({
    answerId: "none",
    reason: `The map knows no ${typeName(name)} in the game area.`,
    closeCall: false,
});

const determineMatching = async (
    question: Question & { id: "matching" },
    context: Context,
): Promise<Result> => {
    const data = question.data;
    if (question.id === "matching" && isLineQuestion(question)) {
        return determineLine(question, context);
    }
    if (STATION_NAME_TYPES.has(data.type) || isEnding(question)) {
        return determineStationName(question, context);
    }
    if (NEAREST_TYPES.has(data.type)) {
        return determineNearestPlace(question, context);
    }
    // A pack without this question cannot tell
    if (data.type === "local") await regionalPoints(data.local);

    const { point, basis, signal } = context;
    const unit = displayUnit();
    if (data.type === "street") {
        throw new Unanswerable(
            "Look at the map: is the named street or path nearest to you the same as the seekers'?",
        );
    }
    if (data.type === "zone" || data.type === "letter-zone") {
        await requireZone(point, data.cat.adminLevel, signal);
    }
    const boundary = await determineMatchingBoundary(data, { signal });
    throwIfAborted(signal);
    if (boundary === false && canBeNone(question)) return noneOf(data.type);
    if (!boundary) {
        throw new Unanswerable("There is nothing to compare against.");
    }

    const parts = turf.flatten(boundary as FeatureCollection<any>).features;
    const at = turf.point([point.lng, point.lat]);
    const same = parts.some((part) =>
        turf.booleanPointInPolygon(at, part as any),
    );
    const answerId = same ? "same" : "different";

    if (
        data.type === "zone" ||
        data.type === "letter-zone" ||
        data.type === "degree-lat" ||
        data.type === "degree-lng" ||
        data.type === "landmass" ||
        data.type === "custom-zone" ||
        isNatureType(data.type)
    ) {
        const border = Math.min(
            ...parts.flatMap((part) =>
                turf
                    .flatten(turf.polygonToLine(part as any) as any)
                    .features.map((line) =>
                        turf.pointToLineDistance(at, line as any, {
                            units: unit,
                        }),
                    ),
            ),
        );
        const { type } = data;
        if (isNatureType(type)) {
            const seekers = { lat: data.lat!, lng: data.lng! };
            const [own, theirs] = await Promise.all(
                [point, seekers].map((x) =>
                    natureName(type, x, { signal }, seekers),
                ),
            );
            return {
                answerId,
                reason: `Your place: ${own?.split(";")[0] ?? "not known"}. The seekers: ${theirs ?? "not known"}.`,
                // The borders of this data are not as exact as others
                closeCall:
                    border <=
                    turf.convertLength(
                        type === "elevation" ? 0.2 : 1,
                        "kilometers",
                        unit,
                    ),
            };
        }
        const name =
            boundary.properties?.["name:en"] ?? boundary.properties?.name;
        const zone =
            data.type === "letter-zone"
                ? "a zone with the same first letter"
                : data.type === "degree-lat" || data.type === "degree-lng"
                  ? "the seekers' degree"
                  : data.type === "landmass"
                    ? "the seekers' landmass"
                    : (name ?? "the zone");
        return {
            answerId,
            reason: `${subject(basis)} ${same ? "inside" : "outside"} ${zone}, ${show(border, unit)} from its border.`,
            closeCall: isClose(border, 0, unit),
        };
    }

    const places = toFeatures(await findMatchingPlaces(data, { signal }));
    const distances = places.map((place: any) =>
        distanceBetween(point, place.geometry.coordinates, unit),
    );
    const theirs = places.map((place: any) =>
        distanceBetween(
            { lat: data.lat!, lng: data.lng! },
            place.geometry.coordinates,
            unit,
        ),
    );
    const shared = theirs.indexOf(Math.min(...theirs));
    const others = distances.filter((_, i) => i !== shared);
    const name = data.type === "custom-points" ? "point" : typeName(data.type);
    if (data.type === "local") {
        const nearest = distances.indexOf(Math.min(...distances));
        const [own, seekers] = [nearest, shared].map(
            (i) => (places[i] as Feature).properties!.name,
        );
        return {
            answerId,
            reason: `${own} is closest at ${show(distances[nearest], unit)}, ${same ? "the same as the seekers'" : `the seekers' is ${seekers}`}.`,
            closeCall:
                others.length > 0 &&
                isClose(
                    Math.min(...others) - distances[shared],
                    distances[shared],
                    unit,
                ),
        };
    }

    return {
        answerId,
        reason: `Your closest ${name} is ${show(Math.min(...distances), unit)} away and ${same ? "" : "not "}the same as the seekers'.`,
        closeCall:
            others.length > 0 &&
            isClose(
                Math.min(...others) - distances[shared],
                distances[shared],
                unit,
            ),
    };
};

const determineWeather = (
    question: Question & { id: "weather" },
    { point }: Context,
): Result => {
    const { metric, field, lat, lng } = question.data;
    if (!field || !isWhole(field)) {
        throw new Unanswerable("The seekers sent no weather map.");
    }
    const imperial = displayUnit() === "miles";
    const text = (at: LatLng) =>
        weatherText(metric, valueAt(field, at), imperial);
    const seekers = { lat, lng };
    const answerId = compareWeather(metric, field, point, seekers);
    if (answerId === "equal") {
        throw new Unanswerable(
            `Both sides have ${text(point)}. You may choose either answer.`,
        );
    }
    const gap = Math.abs(valueAt(field, point) - valueAt(field, seekers));
    return {
        answerId,
        reason: `${METRICS[metric].name}: ${text(point)} at your place, ${text(seekers)} at the seekers'.`,
        closeCall: gap < 2 * METRICS[metric].step,
    };
};

/** Metres: heights between two points of the grid are this far off. */
const CLOSE_HEIGHT = 15;
const measuringResult = (
    own: number,
    theirs: number,
    name: string,
    basis: HiderBasis,
    unit: Units,
): Result => ({
    answerId: own < theirs ? "closer" : "further",
    reason: `${subject(basis)} ${show(own, unit)} from the nearest ${name}, the seekers ${show(theirs, unit)}.`,
    closeCall: isClose(own - theirs, theirs, unit),
});

const determineMeasuring = async (
    question: Question & { id: "measuring" },
    context: Context,
): Promise<Result> => {
    const data = question.data;
    if (NEAREST_TYPES.has(data.type)) {
        return determineNearestPlace(question, context);
    }

    const { point, basis, signal } = context;
    const unit = displayUnit();
    const seekers = { lat: data.lat!, lng: data.lng! };

    if (data.type === "coastline") {
        if (await hasNone(question, { signal })) return noneOf("coast");
        const coast = turf.lineToPolygon(
            await fetchCoastline({ signal }),
        ) as any;
        // Negative on land, as for the drawn area
        const signed = (at: LatLng) =>
            turf.pointToPolygonDistance(turf.point([at.lng, at.lat]), coast, {
                units: unit,
                method: "geodesic",
            });
        const own = signed(point);
        const theirs = signed(seekers);
        return {
            answerId: own > theirs ? "closer" : "further",
            reason: `${subject(basis)} ${show(own, unit)} from the coast, the seekers ${show(theirs, unit)}.`,
            closeCall: isClose(own - theirs, theirs, unit),
        };
    }

    if (data.type === "sea-level") {
        const own = await heightAt(point, seekers, { signal });
        const theirs = await heightAt(seekers, seekers, { signal });
        const gap = Math.abs(own) - Math.abs(theirs);
        return {
            answerId: gap < 0 ? "closer" : "further",
            reason: `${subject(basis)} at a height of about ${Math.round(own)} m, the seekers at ${Math.round(theirs)} m.`,
            closeCall: Math.abs(gap) < CLOSE_HEIGHT,
        };
    }

    let features: Feature<any>[];
    let name = typeName(data.type);
    if (data.type === "admin-measure") {
        await requireZone(point, (data as any).cat?.adminLevel ?? 4, signal);
    }
    if (data.type === "rail-measure") {
        features = await stationList(signal);
        name = "train station";
    } else if (data.type === "mcdonalds" || data.type === "seven11") {
        features = (
            await findPlacesSpecificInZone(
                data.type === "mcdonalds"
                    ? QuestionSpecificLocation.McDonalds
                    : QuestionSpecificLocation.Seven11,
                { signal },
            )
        ).features;
        name = data.type === "mcdonalds" ? "McDonald's" : "7-Eleven";
    } else {
        // Filled in with the zone name while loading, so pass a copy
        features = toFeatures(
            await determineMeasuringBoundary(structuredClone(data), {
                signal,
            }),
        );
        if (data.type === "admin-measure") {
            const level = (data as any).cat?.adminLevel ?? 4;
            name = `${zoneNoun(data.lat, data.lng, level)} border`;
            const lands = await landsAround(seekers, level);
            if (lands && features.length) {
                const [own, theirs] = (
                    await metresToForeignInBackground(
                        lands,
                        [point, seekers],
                        signal,
                    )
                ).map((x) => turf.convertLength(x, "meters", unit));
                return measuringResult(own, theirs, name, basis, unit);
            }
        }
        if (data.type === "highspeed-measure-shinkansen") {
            name = "high-speed line";
        }
        if (data.type === "water") name = "body of water";
        if (data.type === "custom-measure") name = "drawn item";
        if (data.type === "local") {
            throwIfAborted(signal);
            // As the map does, also for a few
            const [own, theirs] = (
                await metresInBackground(features, [point, seekers], signal)
            ).map((x) => turf.convertLength(x, "meters", unit));
            const { name } = regionalById(data.local)!.question;
            return {
                answerId: own < theirs ? "closer" : "further",
                reason: `${name}: ${show(own, unit)} from ${basis === "station" ? "your station" : "you"}, ${show(theirs, unit)} from the seekers.`,
                closeCall: isClose(own - theirs, theirs, unit),
            };
        }
    }
    throwIfAborted(signal);
    if (features.length === 0 && canBeNone(question)) return noneOf(name);
    if (features.length === 0) {
        throw new Unanswerable(`No ${name} was found to measure to.`);
    }

    return measuringResult(
        await distanceToFeatures(point, features, unit),
        await distanceToFeatures(seekers, features, unit),
        name,
        basis,
        unit,
    );
};

/**
 * The truthful answer for the hider. Never guesses: anything missing or not
 * loadable gives "unknown". Rejects only when aborted.
 */
export const determineHiderAnswer = async (
    question: Question,
    hiderState: HiderState,
    radius: number,
    unit: Units,
    signal?: AbortSignal,
): Promise<HiderAnswer> => {
    throwIfAborted(signal);
    const basis = determineBasis(question, hiderState, radius, unit);
    const unknown = (message: string): HiderAnswer => ({
        status: "unknown",
        basis,
        message,
    });

    const point = basis === "spot" ? hiderState.spot : hiderState.station;
    if (!point) {
        return unknown(
            basis === "spot"
                ? "Your exact spot is missing."
                : "Choose your station first.",
        );
    }
    const context: Context = { point, basis, hiderState, signal };

    try {
        let result: Result;
        switch (question.id) {
            case "radius":
                result = await determineRadius(question, context);
                break;
            case "thermometer":
                result = determineThermometer(question, context);
                break;
            case "tentacles":
                result = await determineTentacles(question, context);
                break;
            case "matching":
                result = await determineMatching(question, context);
                break;
            case "measuring":
                result = await determineMeasuring(question, context);
                break;
            case "weather":
                result = determineWeather(question, context);
                break;
        }
        const answer = (await answerChoices(question, signal)).find(
            (x) => x.id === result.answerId,
        )!;
        throwIfAborted(signal);
        return {
            status: "ok",
            answerId: answer.id,
            label: answer.label,
            patch: answer.patch,
            basis,
            // A name can end with a full stop of its own: "Kirchberg, B.E.I."
            reason: result.reason.replace(/\.\.$/, "."),
            closeCall: result.closeCall,
        };
    } catch (error) {
        throwIfAborted(signal);
        if ((error as Error)?.name === "AbortError") throw error;
        if (error instanceof Unanswerable) return unknown(error.message);
        const detail = error instanceof Error ? ` ${error.message}` : "";
        return unknown(`Could not work out this answer.${detail}`);
    }
};
