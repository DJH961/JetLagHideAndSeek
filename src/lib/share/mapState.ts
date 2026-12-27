/**
 * The shareable part of a map. Only the fields listed in `MapState` are ever
 * read or written, so hider data (see `@/lib/hider`) cannot leak through it.
 */
import { persistentAtom } from "@nanostores/persistent";
import type { FeatureCollection } from "geojson";
import { z } from "zod";

import {
    additionalMapGeoLocations,
    type CustomPreset,
    customPresets,
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    disregardedStations,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoJSON,
    mapGeoLocation,
    permanentOverlay,
    polyGeoJSON,
    questions,
    useCustomStations,
} from "@/lib/context";
import type {
    AdditionalMapGeoLocations,
    CustomStation,
    OpenStreetMap,
} from "@/maps/api";
import type { MapArea } from "@/maps/engine";
import {
    type Question,
    type Questions,
    questionSchema,
    questionsSchema,
    type Units,
} from "@/maps/schema";

export interface GameArea {
    /** Null when the area is a drawn polygon. */
    location: OpenStreetMap | null;
    additionalLocations: AdditionalMapGeoLocations[];
    polygon: MapArea | null;
}

export interface StationSettings {
    hidingRadius: number;
    hidingRadiusUnits: Units;
    zoneOptions: string[];
    useCustomStations: boolean;
    customStations: CustomStation[];
    includeDefaultStations: boolean;
    disabledStations: string[];
}

export interface MapState {
    area: GameArea;
    questions: Questions;
    stations: StationSettings;
    presets: CustomPreset[];
    overlay: FeatureCollection | null;
    /** Only kept on this phone and among seekers; never in links or files. */
    disregarded?: string[];
}

export class MapDataError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "MapDataError";
    }
}

const isObject = (value: unknown): value is Record<string, any> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const locationSchema = z.object({
    type: z.literal("Feature"),
    geometry: z.object({
        type: z.literal("Point"),
        coordinates: z.array(z.number()).min(2),
    }),
    properties: z
        .object({
            // Both end up in Overpass queries
            osm_id: z.number().int(),
            osm_type: z.enum(["W", "R", "N"]),
        })
        .passthrough(),
});

const parseLocation = (value: unknown): OpenStreetMap => {
    const result = locationSchema.safeParse(value);
    if (!result.success) throw new MapDataError("Invalid game area location");
    const properties: Record<string, unknown> = { ...result.data.properties };
    delete properties.isHidingZone;
    delete properties.questions;
    delete properties.presets;
    return { ...result.data, properties } as unknown as OpenStreetMap;
};

const parsePolygon = (features: unknown): MapArea => {
    const valid =
        Array.isArray(features) &&
        features.length > 0 &&
        features.every(
            (f) =>
                isObject(f) &&
                isObject(f.geometry) &&
                (f.geometry.type === "Polygon" ||
                    f.geometry.type === "MultiPolygon") &&
                Array.isArray(f.geometry.coordinates),
        );
    if (!valid) throw new MapDataError("Invalid game area polygon");
    return { type: "FeatureCollection", features: features as any };
};

const parseAdditional = (value: unknown): AdditionalMapGeoLocations[] => {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) {
        throw new MapDataError("Invalid additional areas");
    }
    return value.map((entry) => ({
        added: entry?.added !== false,
        base: entry?.base === true,
        location: parseLocation(entry?.location),
    }));
};

export const parseGameArea = (value: unknown): GameArea => {
    if (!isObject(value)) throw new MapDataError("Invalid game area");
    if (value.polygon) {
        return {
            location: null,
            additionalLocations: [],
            polygon: parsePolygon(value.polygon.features),
        };
    }
    return {
        location: parseLocation(value.location),
        additionalLocations: parseAdditional(value.additionalLocations),
        polygon: null,
    };
};

const strings = (value: unknown): string[] | null =>
    Array.isArray(value) ? value.filter((x) => typeof x === "string") : null;

/** Missing or unusable settings get the app's defaults. */
export const parseStations = (value: unknown): StationSettings => {
    const data = isObject(value) ? value : {};
    const radius = data.hidingRadius;
    return {
        hidingRadius:
            typeof radius === "number" && Number.isFinite(radius) && radius >= 0
                ? radius
                : 0.5,
        hidingRadiusUnits: ["miles", "kilometers", "meters"].includes(
            data.hidingRadiusUnits,
        )
            ? data.hidingRadiusUnits
            : "miles",
        zoneOptions: strings(data.zoneOptions) ?? ["[railway=station]"],
        useCustomStations: data.useCustomStations === true,
        customStations: (Array.isArray(data.customStations)
            ? data.customStations
            : []
        )
            .filter(
                (s) =>
                    isObject(s) &&
                    Number.isFinite(s.lat) &&
                    Number.isFinite(s.lng),
            )
            .map((s) => ({
                id: String(s.id ?? `${s.lat},${s.lng}`),
                ...(typeof s.name === "string" && { name: s.name }),
                lat: s.lat,
                lng: s.lng,
            })),
        includeDefaultStations: data.includeDefaultStations === true,
        disabledStations: strings(data.disabledStations) ?? [],
    };
};

const parsePresets = (value: unknown): CustomPreset[] =>
    (Array.isArray(value) ? value : [])
        .filter((p) => isObject(p) && p.data)
        .map((p, i) => ({
            id: String(p.id ?? `imported-${Date.now()}-${i}`),
            name: String(p.name ?? "Imported preset"),
            type: String(p.type ?? "custom"),
            data: p.data,
            createdAt: String(p.createdAt ?? new Date().toISOString()),
        }));

const parseQuestions = (value: unknown): Questions => {
    const result = questionsSchema.safeParse(value ?? []);
    if (!result.success) {
        const issue = result.error.issues[0];
        throw new MapDataError(
            `Invalid question ${Number(issue?.path[0] ?? 0) + 1}`,
        );
    }
    return result.data;
};

/**
 * Accepts the text or object of every export the app has produced. Throws
 * `MapDataError` for anything else.
 */
export function parseMapState(json: unknown): MapState {
    let data = json;
    if (typeof json === "string") {
        try {
            data = JSON.parse(json);
        } catch {
            throw new MapDataError("This is not valid map data");
        }
    }
    if (!isObject(data)) throw new MapDataError("This is not valid map data");

    const properties = isObject(data.properties) ? data.properties : {};
    let area: GameArea;
    if (
        properties.isHidingZone === true ||
        (data.type === "Feature" && data.geometry?.type === "Point")
    ) {
        area = {
            location: parseLocation({
                type: data.type,
                geometry: data.geometry,
                properties: data.properties,
            }),
            additionalLocations: parseAdditional(data.alternateLocations),
            polygon: null,
        };
    } else if (data.type === "FeatureCollection" || data.type === "Feature") {
        area = {
            location: null,
            additionalLocations: [],
            polygon: parsePolygon(
                data.type === "Feature" ? [data] : data.features,
            ),
        };
    } else {
        throw new MapDataError("This is not valid map data");
    }

    const overlay = data.permanentOverlay;
    return {
        area,
        questions: parseQuestions(properties.questions ?? data.questions),
        stations: parseStations(data),
        presets: parsePresets(data.presets ?? properties.presets),
        overlay:
            isObject(overlay) && typeof overlay.type === "string"
                ? (overlay as unknown as FeatureCollection)
                : null,
    };
}

/** A copy of the question holding only fields the schema knows. */
export const cleanQuestion = (question: Question): Question =>
    questionSchema.parse(JSON.parse(JSON.stringify(question)));

export const readGameArea = (): GameArea => {
    const polygon = polyGeoJSON.get();
    if (polygon) {
        return {
            location: null,
            additionalLocations: [],
            polygon: {
                type: "FeatureCollection",
                features: polygon.features,
            },
        };
    }
    return {
        location: mapGeoLocation.get(),
        additionalLocations: additionalMapGeoLocations.get(),
        polygon: null,
    };
};

export const readStations = (): StationSettings => ({
    hidingRadius: hidingRadius.get(),
    hidingRadiusUnits: hidingRadiusUnits.get(),
    zoneOptions: displayHidingZonesOptions.get(),
    useCustomStations: useCustomStations.get(),
    customStations: customStations.get(),
    includeDefaultStations: includeDefaultStations.get(),
    disabledStations: disabledStations.get(),
});

export const readMapState = (): MapState => {
    const disregarded = disregardedStations.get();
    return structuredClone({
        area: readGameArea(),
        questions: questions.get(),
        stations: readStations(),
        presets: customPresets.get(),
        overlay: permanentOverlay.get(),
        ...(disregarded.length > 0 && { disregarded }),
    });
};

/** The export format the app has always used, so older versions open it. */
export function serializeMapState(state: MapState): string {
    const { area, stations, presets, overlay } = state;
    const list = state.questions.map(cleanQuestion);
    const settings = {
        ...parseStations(stations),
        presets: parsePresets(presets),
        permanentOverlay: overlay,
    };

    if (area.polygon) {
        return JSON.stringify({
            type: "FeatureCollection",
            features: area.polygon.features,
            questions: list,
            ...settings,
        });
    }
    const location = parseLocation(area.location);
    return JSON.stringify({
        ...location,
        properties: {
            ...location.properties,
            isHidingZone: true,
            questions: list,
        },
        alternateLocations: parseAdditional(area.additionalLocations),
        ...settings,
    });
}

const sorted = (value: unknown) =>
    JSON.stringify(value ?? null, (_, v) =>
        v && typeof v === "object" && !Array.isArray(v)
            ? Object.fromEntries(
                  Object.keys(v)
                      .sort()
                      .map((k) => [k, v[k]]),
              )
            : v,
    );

/** Equal as JSON, whatever the order of the keys. */
export const sameJson = (a: unknown, b: unknown) => sorted(a) === sorted(b);

/** The game area as `parseGameArea` would return it, if it can. */
const currentGameArea = () => {
    const raw = readGameArea();
    try {
        return parseGameArea(raw);
    } catch {
        return raw;
    }
};

/** Changes the game area, leaving the loaded boundary alone if unchanged. */
export function applyGameArea(area: GameArea) {
    if (sameJson(area, currentGameArea())) return;
    if (area.polygon) {
        polyGeoJSON.set(structuredClone(area.polygon));
        mapGeoJSON.set(polyGeoJSON.get());
        return;
    }
    mapGeoLocation.set(structuredClone(area.location!));
    additionalMapGeoLocations.set(structuredClone(area.additionalLocations));
    polyGeoJSON.set(null);
    mapGeoJSON.set(null);
}

export function applyStations(stations: StationSettings) {
    const next = structuredClone(stations);
    const current = readStations();
    const set = <K extends keyof StationSettings>(
        field: K,
        store: { set: (value: StationSettings[K]) => void },
    ) => {
        if (!sameJson(next[field], current[field])) store.set(next[field]);
    };
    set("hidingRadius", hidingRadius);
    set("hidingRadiusUnits", hidingRadiusUnits);
    set("zoneOptions", displayHidingZonesOptions);
    set("useCustomStations", useCustomStations);
    set("customStations", customStations);
    set("includeDefaultStations", includeDefaultStations);
    set("disabledStations", disabledStations);
}

/**
 * Shows `state` as the current map. A state without presets keeps the user's
 * own preset library.
 */
export function applyMapState(state: MapState) {
    questions.set(structuredClone(state.questions));
    applyGameArea(state.area);
    applyStations(state.stations);
    disregardedStations.set([...(state.disregarded ?? [])]);
    if (state.presets.length) {
        customPresets.set(structuredClone(state.presets));
    }
    permanentOverlay.set(structuredClone(state.overlay));
}

/** The map that was replaced last, for `undoReplace`. */
export const mapBackup = persistentAtom<MapState | null>("mapBackup", null, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

const replaceListeners = new Set<() => void>();

/** Called before the whole map is swapped; a live room has to be left then. */
export const onMapReplace = (listener: () => void) => {
    replaceListeners.add(listener);
    return () => void replaceListeners.delete(listener);
};

/** Like `applyMapState`, but remembers the current map. Leaves any room. */
export function replaceMap(state: MapState) {
    replaceListeners.forEach((listener) => listener());
    mapBackup.set(readMapState());
    applyMapState(state);
}

/** Restores the map from before the last `replaceMap`. Leaves any room. */
export function undoReplace(): boolean {
    const backup = mapBackup.get();
    if (!backup) return false;
    replaceListeners.forEach((listener) => listener());
    applyMapState(backup);
    customPresets.set(structuredClone(backup.presets));
    mapBackup.set(null);
    return true;
}
