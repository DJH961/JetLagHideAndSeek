import * as turf from "@turf/turf";
import type { Feature } from "geojson";
import _ from "lodash";
import osmtogeojson from "osmtogeojson";

import { trainStations } from "@/lib/context";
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
    throwIfAborted,
} from "@/maps/api";
import { arcDistance, extractStationName } from "@/maps/geo-utils";
import { findAdminZoneInfo } from "@/maps/questions/measuring";
import type { APILocations, Question } from "@/maps/schema";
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

const airports = async (pin: Pin, options: RequestOptions) => {
    const data = await findPlacesInZone(
        '["aeroway"="aerodrome"]["iata"]',
        "Finding airports...",
        "nwr",
        "center",
        [],
        0,
        options,
    );
    return nearestPlace(
        pin,
        _.uniqBy(data.elements, (x: any) => x.tags?.iata).map((x) =>
            fromElement(x, "Airport"),
        ),
    );
};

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
        `[${LOCATION_FIRST_TAG[location]}=${location}]`,
        `Finding ${prettifyLocation(location, true).toLowerCase()}...`,
        "nwr",
        "center",
        [],
        60,
        options,
    );
    // With this many the question has no effect
    if (data.elements.length >= 1000) return null;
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
    const loaded = trainStations.get();
    const stations = loaded.length
        ? loaded.map((x) => x.properties)
        : await loadStations(options.signal);
    return nearestPlace(
        pin,
        stations.map((x: any) => ({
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
        case "admin-measure": {
            const info = await findAdminZoneInfo(
                pin.lat,
                pin.lng,
                data.cat?.adminLevel ?? 4,
                options,
            );
            if (!info) return null;
            const outline: any = turf.polygonToLine(info.boundary);
            const lines =
                outline.type === "FeatureCollection"
                    ? outline.features
                    : [outline];
            const distances = await Promise.all(
                lines.map((line: any) => metersTo(pin, line)),
            );
            return {
                name: `${info.name} border`,
                distance: Math.min(...distances),
                point: null,
            };
        }
        case "coastline": {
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
