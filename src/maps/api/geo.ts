import * as turf from "@turf/turf";
import type { LatLngTuple } from "leaflet";
import _ from "lodash";

import type { APILocations, OpenStreetMap } from "./types";

export const convertToLongLat = (coordinates: LatLngTuple): number[] => {
    return [coordinates[1], coordinates[0]];
};

export const convertToLatLong = (coordinates: number[]): LatLngTuple => {
    return [coordinates[1], coordinates[0]];
};

export const prettifyLocation = (
    location: APILocations,
    plural: boolean = false,
): string => {
    if (plural) {
        switch (location) {
            case "library":
                return "Libraries";
            default:
                return prettifyLocation(location) + "s";
        }
    }

    switch (location) {
        case "aquarium":
            return "Aquarium";
        case "hospital":
            return "Hospital";
        case "peak":
            return "Mountain";
        case "museum":
            return "Museum";
        case "theme_park":
            return "Theme Park";
        case "zoo":
            return "Zoo";
        case "cinema":
            return "Cinema";
        case "library":
            return "Library";
        case "golf_course":
            return "Golf Course";
        case "consulate":
            return "Foreign Consulate";
        case "park":
            return "Park";
    }
};

export const determineName = (feature: OpenStreetMap) => {
    const props = feature.properties;
    if (props.osm_type === "R") {
        const parts = [props.name, props.state, props.country].filter(Boolean);
        return parts.join(", ");
    } else {
        const parts = [
            (props as any).housenumber
                ? `${(props as any).housenumber} ${(props as any).street}`
                : (props as any).street,
            (props as any).city,
            (props as any).county,
            props.state,
            props.country,
        ].filter(Boolean);
        return parts.join(", ");
    }
};

const ADMIN_KINDS: Record<string, string> = {
    country: "Country",
    state: "Province or state",
    county: "County or district",
    city: "Municipality",
    district: "City district",
};

/** What a search result is, to tell places with the same name apart. */
export const placeKind = ({ properties }: OpenStreetMap) => {
    const { osm_key, osm_value, type = "", countrycode } = properties;
    if (countrycode === "LU" && type === "county") return "Canton";
    if (osm_key === "place") {
        if (osm_value === "state") return "State or region";
        if (osm_value === "county") return "County or district";
    } else if (osm_value === "administrative") {
        return ADMIN_KINDS[type] ?? "Area";
    } else if (osm_value === "census") {
        return "Census area";
    }
    const value = osm_value?.replaceAll("_", " ") || "area";
    return value[0].toUpperCase() + value.slice(1);
};

/** Rough width and height of a place, or null when unknown. */
export const placeSize = (
    { properties }: OpenStreetMap,
    unit: turf.Units = "kilometers",
) => {
    // As reordered by `geocode`: north, west, south, east
    const [north, west, south, east] = properties.extent ?? [];
    if (east === undefined) return null;
    const length = (to: [number, number]) =>
        Math.max(
            1,
            Math.round(turf.distance([west, south], to, { units: unit })),
        );
    const short = unit === "miles" ? "mi" : "km";
    return `about ${length([east, south])} × ${length([west, north])} ${short}`;
};

/** Where a place is and how big, such as "Belgium · about 75 × 104 km". */
export const placeDetail = (feature: OpenStreetMap, unit?: turf.Units) => {
    const { name, county, state, country, type } = feature.properties;
    const within = _.uniq([county, state, country]).filter(
        (x) => x && (x !== name || (x === country && type !== "country")),
    );
    return [within.join(", "), placeSize(feature, unit)]
        .filter(Boolean)
        .join(" · ");
};
