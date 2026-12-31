/**
 * The places of regional questions, from `public/areas/<id>/places.json`. The
 * file is loaded with the first question about it, or ahead of time while the
 * regional game is on, and stays on the phone.
 */
import * as turf from "@turf/turf";
import type { Feature, MultiLineString, MultiPoint, Point } from "geojson";
import _ from "lodash";

import { type AreaPack, publicAreaFile } from "@/lib/areas";
import { regionalById } from "@/lib/game/rules";
import { cacheFetch, CacheType } from "@/maps/api";

export interface AreaPlaces {
    points: Record<
        string,
        [id: string, name: string, lat: number, lng: number][]
    >;
    lines?: Record<string, [lng: number, lat: number][][]>;
}

const loading = new Map<string, Promise<AreaPlaces>>();

/** Rejects when it cannot be had now; the next call tries again. */
export const loadAreaPlaces = (pack: AreaPack) => {
    let found = loading.get(pack.id);
    if (!found) {
        found = (async () => {
            const response = await cacheFetch(
                `${publicAreaFile(pack, "places.json")}?v=${pack.placeData!.version}`,
                undefined,
                CacheType.PERMANENT_CACHE,
            );
            const data = response.ok ? await response.json() : null;
            if (!data?.points) throw new Error("The places did not load.");
            return data as AreaPlaces;
        })();
        loading.set(pack.id, found);
        found.catch(() => loading.delete(pack.id));
    }
    return found;
};

const sourceOf = async (id: string) => {
    const found = regionalById(id);
    if (!found?.question.set || !found.pack.placeData) {
        throw new Error("This app does not know the question.");
    }
    const { pack, question } = found;
    return { data: await loadAreaPlaces(pack), set: question.set! };
};

type Place = Feature<Point, { id: string; name: string }>;

/** One object for good, as other work is kept by it. */
const pointsOf = _.memoize((data: AreaPlaces) =>
    _.mapValues(data.points, (list): Place[] =>
        list.map(([id, name, lat, lng]) =>
            turf.point([lng, lat], { id, name }),
        ),
    ),
);
pointsOf.cache = new WeakMap();

const shapesOf = _.memoize((data: AreaPlaces) => ({
    ..._.mapValues(pointsOf(data), (all): Feature<MultiPoint>[] => [
        turf.multiPoint(all.map((x) => x.geometry.coordinates)),
    ]),
    ..._.mapValues(data.lines, (all): Feature<MultiLineString>[] => [
        turf.multiLineString(all),
    ]),
}));
shapesOf.cache = new WeakMap();

const missing = () => new Error("These places are not in the list.");

/** All places a regional question is about, by its id. */
export const regionalPoints = async (id: string): Promise<Place[]> => {
    const { data, set } = await sourceOf(id);
    const points = pointsOf(data)[set];
    if (!points?.length) throw missing();
    return points;
};

/** What a regional question measures to: places or lines. */
export const regionalShapes = async (
    id: string,
): Promise<Feature<MultiPoint | MultiLineString>[]> => {
    const { data, set } = await sourceOf(id);
    const shapes = shapesOf(data)[set];
    if (!shapes?.[0].geometry.coordinates.length) throw missing();
    return shapes;
};

/* How the names of stations end */

/** Stand before the name of a town. */
const PREFIXES = ["bad", "st", "sankt"];

/** The town: the first word, without brackets and without "Bad" or "St.". */
const townOf = (station: string) =>
    station
        .normalize("NFC")
        .toLowerCase()
        .replace(/\([^)]*\)/g, " ")
        .split(/[^\p{L}]+/u)
        .find((word) => word && !PREFIXES.includes(word)) ?? "";

/** The longest listed ending of the town's name; null for none of them. */
export const endingOf = (station: string, endings: string[]) => {
    const town = townOf(station);
    return (
        _.maxBy(
            endings.filter((x) => town.endsWith(x)),
            "length",
        ) ?? null
    );
};

/** "Überlingen, -ingen", as the card says it. */
export const stationEnding = (station: string, endings: string[]) => {
    const ending = endingOf(station, endings);
    return `${station}, ${ending ? `-${ending}` : "none of these endings"}`;
};
