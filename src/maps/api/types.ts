import type { Feature, MultiPolygon, Point, Polygon } from "geojson";
import type { LatLngTuple } from "leaflet";

import type { Question } from "@/maps/schema";

export interface OpenStreetMap {
    type: string;
    geometry: OpenStreetMapGeometry;
    properties: OpenStreetMapProperties;
}

export interface OpenStreetMapGeometry {
    type: string;
    coordinates: LatLngTuple;
}

export interface OpenStreetMapProperties {
    osm_type: "W" | "R" | "N";
    osm_id: number;
    extent?: number[];
    country?: string;
    state?: string;
    county?: string;
    osm_key: string;
    countrycode: string;
    osm_value: string;
    name: string;
    type: string;
    isHidingZone?: boolean;
    questions?: Question[];
}

export interface AdditionalMapGeoLocations {
    added: boolean;
    location: OpenStreetMap;
    base: boolean;
}

export enum QuestionSpecificLocation {
    McDonalds = '["brand:wikidata"="Q38076"]',
    Seven11 = '["brand:wikidata"="Q259340"]',
}

export enum CacheType {
    CACHE = "jlhs-map-generator-cache",
    ZONE_CACHE = "jlhs-map-generator-zone-cache",
    PERMANENT_CACHE = "jlhs-map-generator-permanent-cache",
}

export interface CustomStation {
    id: string;
    name?: string;
    lat: number;
    lng: number;
}

export interface StationPlaceProperties {
    id: string;
    [key: string]: string | undefined;
}

/**
 * A station. Merged ones keep all their real locations in `stops`, such as a
 * tram stop and the bus stops around it.
 */
export type StationPlace = Feature<Point, StationPlaceProperties> & {
    stops?: StationPlace[];
};
/** The hiding zone: around all locations of the station. */
export type StationCircle = Feature<Polygon | MultiPolygon, StationPlace>;

export type {
    APILocations,
    EncompassingTentacleQuestionSchema,
    HomeGameMatchingQuestions,
    HomeGameMeasuringQuestions,
} from "@/maps/schema";

/** Data could not be loaded. Never treat this as "nothing found". */
export class OverpassError extends Error {
    name = "OverpassError";
}

/** Passed through every function that loads data for a question. */
/**
 * "core" is the game area and its stations; "low" is what the app works
 * without, such as the lines.
 */
export type Priority = "core" | "normal" | "low";

export interface RequestOptions {
    signal?: AbortSignal;
    loadingText?: string;
    /** Never use the network; the result is null when nothing is cached. */
    cachedOnly?: boolean;
    /** Receives each response used, so that it can be handed to other phones. */
    onData?: (item: PreparedItem) => void;
    priority?: Priority;
    /** The caller shows a failure itself. */
    quiet?: boolean;
}

/** An Overpass response as cached, without the address of the host. */
export interface PreparedItem {
    query: string;
    cacheType: CacheType;
    /** Cached under the fixed host instead of the chosen one. */
    fixedHost: boolean;
    /** JSON of the response. */
    text: string;
}
