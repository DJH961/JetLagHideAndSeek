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

export const GEOCODER_API = "https://photon.komoot.io/api/";
export const PASTEBIN_API_POST_URL =
    "https://cors-anywhere.com/https://pastebin.com/api/api_post.php";
export const PASTEBIN_API_RAW_URL = "https://pastebin.com/raw/";
export const PASTEBIN_API_RAW_URL_PROXIED =
    "https://cors-anywhere.com/https://pastebin.com/raw/";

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
