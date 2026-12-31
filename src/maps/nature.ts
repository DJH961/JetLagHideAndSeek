/**
 * Matching questions of expert mode about the land itself: countries, seas,
 * ecoregions and heights. Every phone gets the same data and works out the same
 * area. What is sent is the box around the game area only. The landmass is a
 * question of every game, see `landmass.ts`.
 *
 * Countries: those of an area pack, where the game is within one that has them,
 * else Natural Earth, as in the package world-atlas, up to 1 km off. Seas:
 * `scripts/build-seas.py`. Ecoregions: RESOLVE 2017, CC BY 4.0. Heights:
 * see `heights.ts`.
 */
import * as turf from "@turf/turf";
import type { Feature, MultiPolygon, Polygon } from "geojson";

import { mapGeoJSON, polyGeoJSON } from "@/lib/context";
import { isAsked } from "@/lib/game/rules";

import type { RequestOptions } from "./api/types";
import { areaCountries, zonePackAt } from "./areaZones";
import { gameBox, loadFile, type Spot } from "./gameBox";
import { inBackground } from "./heavy";
import { heightAt, heightBand, sameHeight } from "./heights";
import type { Box, Shape } from "./nearestShape";
import { createMemo } from "./questions/memo";

export const NATURE_TYPES = [
    "foreign-country",
    "elevation",
    "ecoregion",
    "sea",
] as const;
export type NatureType = (typeof NATURE_TYPES)[number];

type Rules = Parameters<typeof isAsked>[1];

export const isNatureType = (type: string): type is NatureType =>
    (NATURE_TYPES as readonly string[]).includes(type);

type Area = Feature<Polygon | MultiPolygon>;

const publicFile = async (name: string, options: RequestOptions) =>
    (
        await loadFile(
            `${import.meta.env.BASE_URL.replace(/\/?$/, "/")}${name}`,
            options,
        )
    ).text();

const ECOREGIONS =
    "https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/Resolve_Ecoregions/FeatureServer/0/query";

const ecoregions = async (box: Box, options: RequestOptions) => {
    // Coarser for a large area, which would be too much otherwise
    const offset = Math.min(
        0.01,
        Math.max(0.001, (box[2] - box[0]) / 1000),
    ).toFixed(3);
    const url = `${ECOREGIONS}?where=1%3D1&geometry=${box.map((x) => x.toFixed(1))}&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=ECO_NAME&outSR=4326&geometryPrecision=3&maxAllowableOffset=${offset}&f=geojson`;
    const response = await loadFile(url, options, async (x) =>
        Array.isArray((await x.json().catch(() => null))?.features),
    );
    const { features } = (await response.json()) as { features: Area[] };
    return features.map(
        (f): Shape => ({
            name: f.properties!.ECO_NAME,
            polygons:
                f.geometry.type === "Polygon"
                    ? [f.geometry.coordinates]
                    : f.geometry.coordinates,
        }),
    );
};

type Mapped = Exclude<NatureType, "elevation">;

const sourceOf = (type: Mapped, box: Box, options: RequestOptions) => {
    switch (type) {
        case "foreign-country":
            return publicFile("countries10.json", options);
        case "sea":
            return publicFile("seas.json", options);
        case "ecoregion":
            return ecoregions(box, options);
    }
};

const found = createMemo<{ name: string; region: Area | null } | null>(20);

/** `seekers` decide which data counts, so that both sides have the same. */
const nearestOf = async (
    type: Mapped,
    pin: Spot,
    options: RequestOptions,
    seekers = pin,
) => {
    const box = gameBox(pin);
    const pack =
        type === "foreign-country"
            ? zonePackAt(seekers.lat, seekers.lng)
            : undefined;
    // A pack of one country has no others to compare
    const own =
        pack && !pack.country ? await areaCountries(pack.id) : undefined;
    const key = [type, pin.lat, pin.lng, ...box, own ? pack!.id : ""].join();
    return found(key, async () =>
        inBackground(
            "nearestAt",
            [
                type,
                own ?? (await sourceOf(type, box, options)),
                box,
                { lat: pin.lat, lng: pin.lng },
            ],
            options.signal,
        ),
    );
};

/** The area of a "yes"; false when nobody can tell, so nothing is ruled out. */
export const natureBoundary = async (
    type: NatureType,
    pin: Spot,
    options: RequestOptions = {},
): Promise<Area | false> =>
    (type === "elevation"
        ? await sameHeight(pin, options)
        : (await nearestOf(type, pin, options))?.region) ?? false;

/**
 * What it is at a place: "Belgium", "North Sea", "302 m". `pin` is that of the
 * seekers, whose grid of heights counts.
 */
export const natureName = async (
    type: NatureType,
    at: Spot,
    options: RequestOptions = {},
    pin = at,
): Promise<string | null> => {
    if (type !== "elevation") {
        return (await nearestOf(type, at, options, pin))?.name ?? null;
    }
    const height = await heightAt(at, pin, options);
    const [low, high] = heightBand(height).map(Math.round);
    return `${Math.round(height)} m; the same is ${low} to ${high} m`;
};

/** Those which these rules have and which need data of their own. */
const wanted = (rules: Rules) =>
    NATURE_TYPES.filter(
        // Heights come with `lib/warmUp.ts` in every game
        (type) => type !== "elevation" && isAsked(`matching:${type}`, rules),
    );

export const hasNature = (rules: Rules) => wanted(rules).length > 0;

/** Gets the data ahead of time while there is a connection. */
export const preloadNature = async (rules: Rules) => {
    const area = polyGeoJSON.get() ?? mapGeoJSON.get();
    if (!area?.features.length) return;
    const [west, south, east, north] = turf.bbox(area);
    const middle = { lat: (south + north) / 2, lng: (west + east) / 2 };
    await Promise.allSettled(wanted(rules).map((x) => natureName(x, middle)));
};
