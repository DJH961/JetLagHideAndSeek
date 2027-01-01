import type { APILocations } from "@/maps/schema";

export const OVERPASS_HOSTS = {
    "overpass-api.de (official; often slow)":
        "https://overpass-api.de/api/interpreter",
    "private.coffee (unofficial; backup)":
        "https://overpass.private.coffee/api/interpreter",
    "maps.mail.ru (unofficial; fast but sometimes unavailable)":
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
} as const;

// Public by design: it is sent with every tile request. Get a free one at
// https://carto.com/basemaps/apikey/. While empty, OpenStreetMap tiles are used.
export const CARTO_API_KEY = "cb1_5vnv_1_f97a9bb5f530425720a98096";

// Also public. The free plan allows 150,000 tiles a month; when it is used up
// the map falls back to CARTO. A key entered in Settings is used instead.
export const THUNDERFOREST_API_KEY = "64c6985974b548faa5d18de32e44cea4";

export const GEOCODER_API = "https://photon.komoot.io/api/";

export const ICON_COLORS = {
    black: "#3D3D3D",
    blue: "#2A81CB",
    gold: "#FFD326",
    green: "#2AAD27",
    grey: "#7B7B7B",
    orange: "#CB8427",
    red: "#CB2B3E",
    violet: "#9C2BCB",
};

export const LOCATION_FIRST_TAG: {
    [key in APILocations]:
        | "amenity"
        | "tourism"
        | "leisure"
        | "diplomatic"
        | "natural";
} = {
    aquarium: "tourism",
    hospital: "amenity",
    peak: "natural",
    museum: "tourism",
    theme_park: "tourism",
    zoo: "tourism",
    cinema: "amenity",
    library: "amenity",
    golf_course: "leisure",
    consulate: "diplomatic",
    park: "leisure",
};

/** Honorary consulates are none, by the rulebook. */
export const isHonorary = (tags: Record<string, string> | undefined) =>
    /honorary/.test(tags?.consulate ?? "") ||
    // Often tagged as an ordinary one
    /onorar|onorair/.test(tags?.name ?? "");

/** Finds all places of a kind on the map server. */
export const placeFilter = (type: APILocations) =>
    `[${LOCATION_FIRST_TAG[type]}=${type}]${type === "consulate" ? '["consulate"!~"honorary"]["name"!~"onorar|onorair"]' : ""}`;

/**
 * Cities of a million and more. A pattern is faster on the map server than
 * comparing numbers.
 */
export const MAJOR_CITY_FILTER =
    '[place=city]["population"~"^[1-9][0-9]{6,}$"]';

export const BLANK_GEOJSON = {
    type: "FeatureCollection",
    features: [
        {
            type: "Feature",
            properties: {},
            geometry: {
                type: "Polygon",
                coordinates: [
                    [
                        [-180, -90],
                        [180, -90],
                        [180, 90],
                        [-180, 90],
                        [-180, -90],
                    ],
                ],
            },
        },
    ],
};
