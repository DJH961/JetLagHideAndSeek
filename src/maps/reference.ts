import * as turf from "@turf/turf";
import type { Feature } from "geojson";
import _ from "lodash";
import osmtogeojson from "osmtogeojson";

import { mapGeoJSON } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { isEnding, regionalById } from "@/lib/game/rules";
import {
    fetchCoastline,
    findAdminBoundary,
    findPlacesInZone,
    findPlacesSpecificInZone,
    findTentacleLocations,
    nearestToQuestion,
    placeFilter,
    prettifyLocation,
    QuestionSpecificLocation,
    type RequestOptions,
    throwIfAborted,
} from "@/maps/api";
import type { MapArea } from "@/maps/engine";
import { allStops, arcDistance, extractStationName } from "@/maps/geo-utils";
import { metresInBackground, metresToForeignInBackground } from "@/maps/heavy";
import { heightAt } from "@/maps/heights";
import { landmassName } from "@/maps/landmass";
import { insideOf, metroAround } from "@/maps/metro";
import { isNatureType, natureName } from "@/maps/nature";
import {
    determineMeasuringBoundary,
    findAdminZoneInfo,
    landsAround,
} from "@/maps/questions/measuring";
import { hasNone } from "@/maps/questions/none";
import {
    endingOf,
    regionalPoints,
    regionalShapes,
    stationEnding,
} from "@/maps/regional";
import type { APILocations, Question, Units } from "@/maps/schema";
import { loadStations } from "@/maps/stations";

/** What a question compares the hider with, e.g. the seekers' nearest library. */
export interface Reference {
    /** "Cité Bibliothèque", "Canton Luxembourg", "Coastline". */
    name: string;
    /** Metres from the question's pin; null when it lies inside an area. */
    distance: number | null;
    /** Where it is, when it is a single place. */
    point: { lat: number; lng: number } | null;
}

type Pin = { lat: number; lng: number };

const metersTo = (pin: Pin, feature: any) =>
    arcDistance(turf.point([pin.lng, pin.lat]), feature, "meters");

/** The closest of several points, or null without any. */
const nearestPlace = (
    pin: Pin,
    places: { lat: number; lng: number; name: string }[],
): Reference | null => {
    const from = [pin.lng, pin.lat];
    const nearest = _.minBy(places, (place) =>
        turf.distance(from, [place.lng, place.lat]),
    );
    if (!nearest) return null;
    return {
        name: nearest.name,
        distance: turf.distance(from, [nearest.lng, nearest.lat], {
            units: "meters",
        }),
        point: { lat: nearest.lat, lng: nearest.lng },
    };
};

const fromElement = (element: any, fallback: string) => ({
    lng: element.center ? element.center.lon : element.lon,
    lat: element.center ? element.center.lat : element.lat,
    name: element.tags?.["name:en"] ?? element.tags?.name ?? fallback,
});

const fromFeature = (feature: any, fallback: string) => ({
    lng: feature.geometry.coordinates[0],
    lat: feature.geometry.coordinates[1],
    name:
        feature.properties?.["name:en"] || feature.properties?.name || fallback,
});

// The queries below are those of the answers, so that both use the same data.

export const airportPlaces = async (options: RequestOptions) => {
    const data = await findPlacesInZone(
        '["aeroway"="aerodrome"]["iata"]',
        "Finding airports...",
        "nwr",
        "center",
        [],
        0,
        options,
    );
    return _.uniqBy(data.elements, (x: any) => x.tags?.iata).map((x) =>
        fromElement(x, "Airport"),
    );
};

const airports = async (pin: Pin, options: RequestOptions) =>
    nearestPlace(pin, await airportPlaces(options));

const cities = async (pin: Pin, options: RequestOptions) => {
    const data = await findPlacesInZone(
        '[place=city]["population"~"^[1-9]+[0-9]{6}$"]',
        "Finding cities...",
        "nwr",
        "center",
        [],
        0,
        options,
    );
    return nearestPlace(
        pin,
        data.elements.map((x: any) => fromElement(x, "Major city")),
    );
};

const allInZone = async (
    pin: Pin,
    location: APILocations,
    options: RequestOptions,
) => {
    const data = await findPlacesInZone(
        placeFilter(location),
        `Finding ${prettifyLocation(location, true).toLowerCase()}...`,
        "nwr",
        "center",
        [],
        60,
        options,
    );
    return nearestPlace(
        pin,
        data.elements.map((x: any) =>
            fromElement(x, prettifyLocation(location)),
        ),
    );
};

const brand = async (
    pin: Pin,
    location: QuestionSpecificLocation,
    name: string,
    options: RequestOptions,
) => {
    const points = await findPlacesSpecificInZone(location, options);
    return nearestPlace(
        pin,
        points.features.map((x: any) => fromFeature(x, name)),
    );
};

const station = async (pin: Pin, options: RequestOptions) => {
    // Also the ones already ruled out, as for the answer
    const stations = await loadStations(options.signal);
    return nearestPlace(
        pin,
        allStops(stations).map((x: any) => ({
            lng: x.geometry.coordinates[0],
            lat: x.geometry.coordinates[1],
            name: extractStationName(x) || "Unnamed station",
        })),
    );
};

const zoneName = (zone: any): string =>
    zone.properties?.["name:en"] ?? zone.properties?.name ?? "Unnamed zone";

const featureList = (geo: any): Feature<any>[] =>
    Array.isArray(geo) ? geo : (geo?.features ?? []);

/** The closest drawn item: points, lines or areas. */
const nearestShape = async (
    pin: Pin,
    features: Feature<any>[],
    fallback: string,
): Promise<Reference | null> => {
    if (features.length === 0) return null;
    const measured = await Promise.all(
        features.map(async (feature, i) => ({
            feature,
            name:
                feature.properties?.["name:en"] ||
                feature.properties?.name ||
                `${fallback} ${i + 1}`,
            distance: await metersTo(pin, feature),
        })),
    );
    const { feature, name, distance } = _.minBy(measured, "distance")!;
    const geometry: any = feature.geometry ?? feature;
    return {
        name,
        distance:
            distance === 0 && /Polygon/.test(geometry.type) ? null : distance,
        point:
            geometry.type === "Point"
                ? {
                      lat: geometry.coordinates[1],
                      lng: geometry.coordinates[0],
                  }
                : null,
    };
};

const referenceFor = async (
    question: Question & { id: "matching" | "measuring" },
    options: RequestOptions,
): Promise<Reference | null> => {
    const data = question.data as any;
    const pin = { lat: data.lat, lng: data.lng };
    const type: string = question.data.type;

    switch (question.data.type) {
        case "airport":
            return airports(pin, options);
        case "major-city":
        case "city":
            return cities(pin, options);
        case "zone":
        case "letter-zone": {
            const zone = await findAdminBoundary(
                pin.lat,
                pin.lng,
                data.cat.adminLevel,
                options,
            );
            return zone
                ? { name: zoneName(zone), distance: null, point: null }
                : null;
        }
        case "foreign-country":
        case "elevation":
        case "ecoregion":
        case "sea": {
            const name = await natureName(question.data.type, pin, options);
            return name ? { name, distance: null, point: null } : null;
        }
        case "admin-measure": {
            const info = await findAdminZoneInfo(
                pin.lat,
                pin.lng,
                data.cat?.adminLevel ?? 4,
                options,
            );
            if (!info) return null;
            const lands = await landsAround(pin, data.cat?.adminLevel ?? 4);
            if (lands) {
                const [distance] = await metresToForeignInBackground(
                    lands,
                    [pin],
                    options.signal,
                );
                return { name: `${info.name} border`, distance, point: null };
            }
            // The same lines as for the answer
            const lines: any[] = await determineMeasuringBoundary(
                { ...structuredClone(data), lat: pin.lat, lng: pin.lng },
                options,
            );
            const distances = await Promise.all(
                lines.map((line: any) => metersTo(pin, line)),
            );
            return {
                name: `${info.name} border`,
                distance: Math.min(...distances),
                point: null,
            };
        }
        case "water": {
            const all = await determineMeasuringBoundary(
                question.data as any,
                options,
            );
            if (!all) return null;
            return {
                name: "Water",
                distance: (await metresInBackground(all, [pin]))[0],
                point: null,
            };
        }
        case "sea-level":
            return {
                name: `${Math.round(await heightAt(pin, pin, options))} m above the sea`,
                distance: null,
                point: null,
            };
        case "landmass": {
            const name = await landmassName(pin, options);
            return name ? { name, distance: null, point: null } : null;
        }
        case "street":
            // Read from the map
            return null;
        case "coastline": {
            if (await hasNone(question, options)) return null;
            const coast = turf.lineToPolygon(
                await fetchCoastline(options),
            ) as any;
            const distance = turf.pointToPolygonDistance(
                turf.point([pin.lng, pin.lat]),
                coast,
                { units: "meters", method: "geodesic" },
            );
            return {
                name: "Coastline",
                distance: Math.abs(distance),
                point: null,
            };
        }
        case "highspeed-measure-shinkansen": {
            const lines = osmtogeojson(
                await findPlacesInZone(
                    "[highspeed=yes]",
                    "Finding high-speed lines...",
                    "nwr",
                    "geom",
                    [],
                    0,
                    options,
                ),
            ).features.filter((x) => x.geometry.type === "LineString");
            if (lines.length === 0) return null;
            const from = turf.point([pin.lng, pin.lat]);
            const nearest = _.minBy(lines, (line: any) =>
                turf.pointToLineDistance(from, line),
            ) as any;
            return {
                name: nearest.properties?.name ?? "High-speed line",
                distance: await metersTo(pin, nearest),
                point: null,
            };
        }
        case "custom-zone": {
            const from = turf.point([pin.lng, pin.lat]);
            const zones = featureList(data.geo);
            const index = zones.findIndex(
                (zone: any) =>
                    /Polygon/.test(zone.geometry?.type) &&
                    turf.booleanPointInPolygon(from, zone),
            );
            if (index === -1) return null;
            return {
                name:
                    zones[index].properties?.name || `Custom zone ${index + 1}`,
                distance: null,
                point: null,
            };
        }
        case "custom-points":
            return nearestShape(pin, featureList(data.geo), "Custom point");
        case "custom-measure":
            return nearestShape(pin, featureList(data.geo), "Drawn item");
        case "mcdonalds":
            return brand(
                pin,
                QuestionSpecificLocation.McDonalds,
                "McDonald's",
                options,
            );
        case "seven11":
            return brand(
                pin,
                QuestionSpecificLocation.Seven11,
                "7-Eleven",
                options,
            );
        case "rail-measure":
        case "same-first-letter-station":
        case "same-length-station":
        case "same-train-line":
            return station(pin, options);
        case "local": {
            const own = regionalById(data.local)?.question;
            if (!own) return null;
            if (own.about === "ending") {
                const found = await station(pin, options);
                return (
                    found && {
                        ...found,
                        name: stationEnding(found.name, own.endings!),
                    }
                );
            }
            if (own.about === "points") {
                return nearestPlace(
                    pin,
                    (await regionalPoints(data.local)).map((x) =>
                        fromFeature(x, own.name),
                    ),
                );
            }
            const [distance] = await metresInBackground(
                await regionalShapes(data.local),
                [pin],
            );
            return { name: own.name, distance, point: null };
        }
        case "same-line":
        case "same-mode":
            // About the line, wherever the pin is
            return null;
    }

    if (type.endsWith("-full")) {
        return allInZone(
            pin,
            type.slice(0, -"-full".length) as APILocations,
            options,
        );
    }

    const place: any = await nearestToQuestion(data, options);
    return nearestPlace(pin, [
        fromFeature(place, prettifyLocation(type as APILocations)),
    ]);
};

/**
 * The reference of matching and measuring questions, null for the other types
 * or where there is none. Uses the same places as the answer itself.
 */
export const findReference = async (
    question: Question,
    options: RequestOptions = {},
): Promise<Reference | null> => {
    throwIfAborted(options.signal);
    if (question.id !== "matching" && question.id !== "measuring") return null;
    const reference = await referenceFor(question, options);
    throwIfAborted(options.signal);
    return reference;
};

/* Where a small move of the pin changes what a question is about. */

/** Pins closer than this to a change are flagged, as GPS is often this far off. */
export const EDGE_WARNING_METRES = 50;

export interface Place {
    id: string;
    name: string;
    lat: number;
    lng: number;
}

export interface PinZone {
    /** What the pin falls into; two pins differ in outcome when this does. */
    id: string;
    name: string;
    /** Metres the pin can move before this changes; Infinity when it can't. */
    margin: number;
    /** What is on the other side, when known. */
    neighbour: string | null;
    /** Which border `margin` leads to, when the neighbour isn't known. */
    border?: string;
    /** Tentacles: on which side of the reach the neighbour is. */
    side?: "inside" | "outside";
    /** The place the question refers to. */
    place: Place | null;
    /** The area whose border decides. */
    area: Feature<any> | null;
    /** Tentacles: the places within reach. */
    members?: Place[];
}

const placeId = (lat: number, lng: number) =>
    `${lat.toFixed(5)},${lng.toFixed(5)}`;

const toPlace = (x: { lat: number; lng: number; name: string }): Place => ({
    ...x,
    id: placeId(x.lat, x.lng),
});

const metresApart = (a: Pin, b: Pin) =>
    turf.distance([a.lng, a.lat], [b.lng, b.lat], { units: "meters" });

/**
 * The nearest of `places`, and how far the pin is from the line where another
 * outcome would be nearer. `outcome` says which places count as the same.
 */
const nearestZone = (
    pin: Pin,
    places: Place[],
    outcome: (place: Place) => string = (place) => place.id,
): PinZone | null => {
    const nearest = _.minBy(places, (place) => metresApart(pin, place));
    if (!nearest) return null;
    const first = metresApart(pin, nearest);
    let margin = Infinity;
    let neighbour: string | null = null;
    for (const other of places) {
        if (outcome(other) === outcome(nearest)) continue;
        const between = metresApart(nearest, other);
        if (between === 0) continue;
        // Distance to the line halfway between the two places
        const distance =
            (metresApart(pin, other) ** 2 - first ** 2) / (2 * between);
        if (distance < margin) {
            margin = distance;
            neighbour = other.name;
        }
    }
    return {
        id: outcome(nearest),
        name: nearest.name,
        margin,
        neighbour,
        place: nearest,
        area: null,
    };
};

const borderDistance = (pin: Pin, area: any) => {
    const from = turf.point([pin.lng, pin.lat]);
    const outline: any = turf.polygonToLine(area);
    return Math.min(
        ...turf
            .flatten(outline)
            .features.map((line: any) =>
                turf.pointToLineDistance(from, line, { units: "meters" }),
            ),
    );
};

const adminZone = async (
    pin: Pin,
    level: any,
    byLetter: boolean,
    options: RequestOptions,
): Promise<PinZone> => {
    const zone: any = await findAdminBoundary(pin.lat, pin.lng, level, options);
    if (!zone) {
        return {
            id: "none",
            name: "No zone",
            margin: Infinity,
            neighbour: null,
            place: null,
            area: null,
        };
    }
    const name = zoneName(zone);
    return {
        id: byLetter
            ? name[0].toUpperCase()
            : String(zone.properties?.id ?? zone.id ?? name),
        name,
        margin: borderDistance(pin, zone),
        neighbour: null,
        border: name,
        place: null,
        area: zone,
    };
};

const customZone = (pin: Pin, geo: any): PinZone | null => {
    const zones = featureList(geo).filter((zone: any) =>
        /Polygon/.test(zone.geometry?.type),
    );
    if (zones.length === 0) return null;
    const from = turf.point([pin.lng, pin.lat]);
    const label = (i: number) =>
        zones[i]?.properties?.name || `Custom zone ${i + 1}`;
    const inside = zones.findIndex((zone: any) =>
        turf.booleanPointInPolygon(from, zone),
    );
    const distances = zones.map((zone) => borderDistance(pin, zone));
    const closest = distances.indexOf(Math.min(...distances));
    return {
        id: inside === -1 ? "outside" : String(inside),
        name: inside === -1 ? "Outside the zones" : label(inside),
        margin: distances[closest],
        neighbour: null,
        border: label(closest),
        place: null,
        area: zones[inside === -1 ? closest : inside] as Feature<any>,
    };
};

/** The places a nearest-place matching question chooses between. */
const matchingPlaces = async (
    data: any,
    options: RequestOptions,
): Promise<Place[] | null> => {
    const zoneSearch = async (
        filter: string,
        loading: string,
        timeout: number,
    ) =>
        (
            await findPlacesInZone(
                filter,
                loading,
                "nwr",
                "center",
                [],
                timeout,
                options,
            )
        ).elements;
    const type: string = data.type;

    if (type === "airport") {
        const found = await zoneSearch(
            '["aeroway"="aerodrome"]["iata"]',
            "Finding airports...",
            0,
        );
        return _.uniqBy(found, (x: any) => x.tags?.iata).map((x) =>
            toPlace(fromElement(x, "Airport")),
        );
    }
    if (type === "major-city") {
        const found = await zoneSearch(
            '[place=city]["population"~"^[1-9]+[0-9]{6}$"]',
            "Finding cities...",
            0,
        );
        return found.map((x: any) => toPlace(fromElement(x, "Major city")));
    }
    if (type === "local") {
        return (await regionalPoints(data.local)).map((x) =>
            toPlace(fromFeature(x, "Unnamed place")),
        );
    }
    if (type === "custom-points") {
        return featureList(data.geo).map((x, i) =>
            toPlace(fromFeature(x, `Custom point ${i + 1}`)),
        );
    }
    if (type.endsWith("-full")) {
        const location = type.slice(0, -"-full".length) as APILocations;
        const found = await zoneSearch(
            placeFilter(location),
            `Finding ${prettifyLocation(location, true).toLowerCase()}...`,
            60,
        );
        return found.map((x: any) =>
            toPlace(fromElement(x, prettifyLocation(location))),
        );
    }

    // The nearest one only; anything close enough to matter is just beyond it
    const fallback = prettifyLocation(type as APILocations);
    const nearest = toPlace(
        fromFeature(await nearestToQuestion(data, options), fallback),
    );
    const around = await findTentacleLocations(
        {
            lat: data.lat,
            lng: data.lng,
            radius: metresApart(data, nearest) + 3 * EDGE_WARNING_METRES,
            unit: "meters",
            locationType: type as APILocations,
        },
        "Finding matching locations...",
        options,
    );
    return _.uniqBy(
        [
            nearest,
            ...around.features.map((x) => toPlace(fromFeature(x, fallback))),
        ],
        "id",
    );
};

const stationZone = async (
    pin: Pin,
    type: string,
    options: RequestOptions,
    endings?: string[],
) => {
    // Also the ones already ruled out, as for the answer
    const stations = await loadStations(options.signal);
    const places = allStops(stations).map((x) =>
        toPlace({
            lng: x.geometry.coordinates[0],
            lat: x.geometry.coordinates[1],
            name: extractStationName(x) || "Unnamed station",
        }),
    );
    // Stations which give the same answer don't count as a change
    return nearestZone(pin, places, (place) => {
        if (endings) return endingOf(place.name, endings) ?? "";
        if (type === "same-first-letter-station") {
            return place.name[0].toUpperCase();
        }
        if (type === "same-length-station") return String(place.name.length);
        return place.id;
    });
};

const inGame = (place: Feature<any>) => {
    const area = mapGeoJSON.get();
    return (
        !area?.features.length ||
        insideOf(area as MapArea)(place.geometry.coordinates)
    );
};

const tentacleZone = async (
    data: any,
    options: RequestOptions,
): Promise<PinZone> => {
    const reach = turf.convertLength(data.radius, data.unit, "meters");
    if (data.locationType === "metro") {
        const { near } = await metroAround(data, options);
        return reachZone(
            near.map(({ id, name, distance, point: [lng, lat] }) => ({
                id,
                name,
                lat,
                lng,
                distance,
            })),
            reach,
        );
    }
    const features: any[] =
        data.locationType === "custom"
            ? featureList(data.places)
            : data.locationType === "local"
              ? (await regionalPoints(data.local)).filter(
                    (x) =>
                        turf.distance([data.lng, data.lat], x, {
                            units: "meters",
                        }) <=
                            (reach + 3 * EDGE_WARNING_METRES) * 1.02 &&
                        inGame(x),
                )
              : (
                    await findTentacleLocations(
                        {
                            lat: data.lat,
                            lng: data.lng,
                            radius: reach + 3 * EDGE_WARNING_METRES,
                            unit: "meters",
                            locationType: data.locationType,
                        },
                        "Determining tentacle locations...",
                        options,
                    )
                ).features.filter(inGame);
    const places = _.uniqBy(
        await Promise.all(
            features.map(async (x) => {
                const place = toPlace(fromFeature(x, "Unnamed place"));
                return { ...place, distance: await metersTo(data, x) };
            }),
        ),
        "id",
    );
    return reachZone(places, reach);
};

const reachZone = (
    places: (Place & { distance: number })[],
    reach: number,
): PinZone => {
    const members = _.sortBy(
        places.filter((x) => x.distance <= reach),
        "id",
    );
    const edge = _.minBy(places, (x) => Math.abs(x.distance - reach));
    return {
        id: members.map((x) => x.id).join(";"),
        name: members.map((x) => x.name).join(", ") || "Nothing in reach",
        margin: edge ? Math.abs(edge.distance - reach) : Infinity,
        neighbour: edge?.name ?? null,
        side: edge && edge.distance <= reach ? "inside" : "outside",
        place: null,
        area: null,
        members,
    };
};

const matchingZone = async (
    data: any,
    options: RequestOptions,
): Promise<PinZone | null> => {
    const pin = { lat: data.lat, lng: data.lng };
    switch (data.type as string) {
        case "zone":
            return adminZone(pin, data.cat.adminLevel, false, options);
        case "letter-zone":
            return adminZone(pin, data.cat.adminLevel, true, options);
        case "custom-zone":
            return customZone(pin, data.geo);
        case "same-first-letter-station":
        case "same-length-station":
        case "same-train-line":
            return stationZone(pin, data.type, options);
        case "same-line":
        case "same-mode":
        case "street":
        case "degree-lat":
        case "degree-lng":
        case "landmass":
            // Islands lie further apart than a pin is off
            return null;
    }
    if (isNatureType(data.type)) return null;
    if (isEnding({ id: "matching", data })) {
        const { endings } = regionalById(data.local)!.question;
        return stationZone(pin, data.type, options, endings);
    }
    const places = await matchingPlaces(data, options);
    return places && nearestZone(pin, places);
};

/**
 * What the pin of a matching or tentacle question falls into. Null for types
 * which change smoothly with the pin. Rejects when data can't be loaded.
 */
export const findPinZone = async (
    question: Question,
    options: RequestOptions = {},
): Promise<PinZone | null> => {
    throwIfAborted(options.signal);
    const zone =
        question.id === "matching"
            ? await matchingZone(question.data, options)
            : question.id === "tentacles"
              ? await tentacleZone(question.data, options)
              : null;
    throwIfAborted(options.signal);
    return zone;
};

/** A sentence for a pin close to a change, else null. */
export const edgeWarning = (zone: PinZone, unit: Units): string | null => {
    if (!(zone.margin < EDGE_WARNING_METRES)) return null;
    const distance = formatDistance({
        value: turf.convertLength(zone.margin, "meters", unit),
        unit,
    });
    if (zone.side) {
        return `${zone.neighbour} is only ${distance} ${zone.side} the reach.`;
    }
    const border = zone.neighbour
        ? `to ${zone.neighbour}`
        : `of ${zone.border}`;
    return `Only ${distance} from the border ${border}.`;
};
