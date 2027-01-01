import * as turf from "@turf/turf";
import _ from "lodash";

import { mapGeoJSON } from "@/lib/context";
import { valueOf } from "@/lib/game/rules";
import {
    findTentacleLocations,
    type RequestOptions,
    type TentacleLocationQuery,
    throwIfAborted,
} from "@/maps/api";
import type { MapArea } from "@/maps/engine";
import {
    arcBuffer,
    arcDistance,
    geoSpatialVoronoi,
    safeUnion,
} from "@/maps/geo-utils";
import { overlapOf } from "@/maps/geo-utils/overlap";
import { insideOf, metroAround, metroCells } from "@/maps/metro";
import { regionalPoints } from "@/maps/regional";
import type { TentacleQuestion, Units } from "@/maps/schema";

import { createMemo } from "./memo";

/** The places of an area pack within reach. */
const regionalPointsNear = async ({
    local,
    lat,
    lng,
    radius,
    unit,
}: TentacleQuestion & { locationType: "local" }) => {
    // First roughly, as the exact way is slow for hundreds of places
    const near = (await regionalPoints(local)).filter(
        (x) => turf.distance([lng, lat], x, { units: unit }) <= radius * 1.02,
    );
    return filterPointsWithinRadius(
        turf.featureCollection(near),
        lng,
        lat,
        radius,
        unit,
    );
};

const loadPoints = async (
    question: TentacleQuestion,
    options: RequestOptions,
): Promise<any> => {
    const points =
        question.locationType === "custom"
            ? await filterPointsWithinRadius(
                  turf.featureCollection(question.places),
                  question.lng,
                  question.lat,
                  question.radius,
                  question.unit,
              )
            : question.locationType === "local"
              ? await regionalPointsNear(question)
              : await findTentacleLocations(
                    question as TentacleLocationQuery,
                    undefined,
                    options,
                );
    throwIfAborted(options.signal);
    // The hiders cannot be nearest to what is not in the game
    const area = mapGeoJSON.get() as MapArea | null;
    if (question.locationType === "custom" || !area?.features.length) {
        return points;
    }
    const inside = insideOf(area);
    return turf.featureCollection(
        points.features.filter((x: any) => inside(x.geometry.coordinates)),
    );
};

const areaNumbers = new WeakMap<object, number>();
let areas = 0;
/** Another one for each game area. */
const areaNumber = () => {
    const area = mapGeoJSON.get();
    if (!area) return 0;
    if (!areaNumbers.has(area)) areaNumbers.set(area, ++areas);
    return areaNumbers.get(area);
};

const partitions = createMemo<{ points: any; cells: any[] }>(20);

/** The places within reach and the part closest to each, computed once. */
export const tentaclePartition = async (
    question: TentacleQuestion,
    options: RequestOptions = {},
) => {
    const { locationType, lat, lng, radius, unit } = question;
    if (locationType === "metro") {
        // Lines, each at its point closest to the seekers; see `metro.ts`
        const { lines } = await metroAround(question, options);
        throwIfAborted(options.signal);
        const points = lines.map(({ id, name, point }) =>
            turf.point(point, { id, name }),
        );
        return { points: turf.featureCollection(points) as any, cells: [] };
    }
    const key = JSON.stringify([
        valueOf(question),
        lat,
        lng,
        radius,
        unit,
        locationType === "custom" ? question.places : areaNumber(),
    ]);
    return partitions(key, async () => {
        const points = await loadPoints(question, options);
        return { points, cells: geoSpatialVoronoi(points).features };
    });
};

const reaches = new WeakMap<object, Map<string, Promise<any>>>();

/** The circle of reach and the part of the map in it, shared by all places. */
const reachableArea = (question: TentacleQuestion, mapData: any) => {
    let cache = reaches.get(mapData);
    if (!cache) {
        cache = new Map();
        reaches.set(mapData, cache);
    }
    const { lat, lng, radius, unit } = question;
    const key = JSON.stringify([lat, lng, radius, unit]);
    let area = cache.get(key);
    if (!area) {
        area = (async () => {
            const circle = await arcBuffer(
                turf.featureCollection([turf.point([lng!, lat!])]),
                radius,
                unit,
            );
            return {
                circle,
                center: [lng!, lat!],
                // Cell corners this close are certainly inside the circle
                inner: turf.convertLength(radius, unit, "kilometers") * 0.99,
                base: turf.intersect(
                    turf.featureCollection([safeUnion(mapData), circle]),
                ),
            };
        })();
        cache.set(key, area);
        area.catch(() => cache.delete(key));
    }
    return area;
};

/** Whether any border segment of the area may run through the box. */
const bordersCross = (
    area: any,
    [w, s, e, n]: [number, number, number, number],
) => {
    const { type, coordinates } = area.geometry;
    const polygons = type === "Polygon" ? [coordinates] : coordinates;
    return polygons.some((rings: number[][][]) =>
        rings.some((ring) =>
            ring.some((to, i) => {
                if (i === 0) return false;
                const from = ring[i - 1];
                return !(
                    (from[0] < w && to[0] < w) ||
                    (from[0] > e && to[0] > e) ||
                    (from[1] < s && to[1] < s) ||
                    (from[1] > n && to[1] > n)
                );
            }),
        ),
    );
};

/**
 * The part of a cell which is on the map and within reach. Only the piece of
 * the map around the cell is intersected, as borders can be very detailed.
 */
const clipCell = (cell: any, { circle, center, inner, base }: any): any => {
    const enclosed = cell.geometry.coordinates[0].every(
        (corner: number[]) => turf.distance(center, corner) < inner,
    );
    const piece = enclosed
        ? turf.polygon(cell.geometry.coordinates)
        : turf.intersect(turf.featureCollection([cell, circle]));
    if (!piece) return null;

    const [w, s, e, n] = turf.bbox(piece);
    const box: [number, number, number, number] = [
        w - 0.001,
        s - 0.001,
        e + 0.001,
        n + 0.001,
    ];
    // Away from every border the piece is either wholly on the map or off it
    if (!bordersCross(base, box)) {
        return turf.booleanPointInPolygon([w, s], base) ? piece : null;
    }

    const nearby = turf.bboxClip(base, box) as any;
    // Parts outside the box are left behind as empty rings
    const polygons = (
        nearby.geometry.type === "Polygon"
            ? [nearby.geometry.coordinates]
            : nearby.geometry.coordinates
    )
        .filter((rings: any[]) => rings[0]?.length >= 4)
        .map((rings: any[]) => rings.filter((ring) => ring.length >= 4));
    if (polygons.length === 0) return null;

    return turf.intersect(
        turf.featureCollection([piece, turf.multiPolygon(polygons)]),
    );
};

/** The cell of the chosen place: by OSM id, else the closest namesake. */
const findChosenCell = (cells: any[], location: any) => {
    const { id, name } = location.properties;
    const byId =
        id && cells.find((x) => x.properties.site.properties.id === id);
    if (byId) return byId;

    const chosen = location.geometry?.coordinates;
    const namesakes = cells.filter(
        (x) => x.properties.site.properties.name === name,
    );
    if (!chosen || namesakes.length < 2) return namesakes[0];
    return _.minBy(namesakes, (x) =>
        turf.distance(x.properties.site.geometry.coordinates, chosen),
    );
};

const filterPointsWithinRadius = async (
    points: any,
    centerLng: number,
    centerLat: number,
    radius: number,
    unit: Units,
) => {
    if (
        centerLng === null ||
        centerLat === null ||
        radius === undefined ||
        radius === null
    ) {
        return points;
    }
    const center = turf.point([centerLng, centerLat]);

    const included = await Promise.all(
        points.features.map(async (feature: any) => {
            const coords =
                feature?.geometry?.coordinates ??
                (feature?.properties?.lon && feature?.properties?.lat
                    ? [feature.properties.lon, feature.properties.lat]
                    : null);

            if (!coords) return false;

            return (
                (await arcDistance(center, turf.point(coords), unit)) <= radius
            );
        }),
    );

    return turf.featureCollection(
        points.features.filter((_: any, index: number) => included[index]),
    );
};

/** The part of the map where the chosen line is the nearest one. */
const adjustPerMetro = async (
    question: TentacleQuestion,
    mapData: any,
    options: RequestOptions,
) => {
    const net = await metroAround(question, options);
    const id = question.location && question.location.properties.id;
    const line = net.lines.find((x) => x.id === id);
    // Named by hand, or the map has changed since
    if (!line) return mapData;
    const reach = await reachableArea(question, mapData);
    throwIfAborted(options.signal);
    if (!reach.base) return null;
    // Where a part of its track is missing, it may be the nearest anywhere
    if (!line.complete) return reach.base;
    const cell = metroCells(net).get(line.id);
    return cell ? overlapOf(cell, reach.base) : null;
};

export const adjustPerTentacle = async (
    question: TentacleQuestion,
    mapData: any,
    options: RequestOptions = {},
) => {
    if (mapData === null) return;
    if (question.location === false) {
        throw new Error("Must have a location");
    }

    if (question.locationType === "metro") {
        return adjustPerMetro(question, mapData, options);
    }

    const { points, cells } = await tentaclePartition(question, options);
    throwIfAborted(options.signal);
    if (points.features.length === 0) return mapData;

    const correctPolygon =
        question.location && findChosenCell(cells, question.location);
    if (!correctPolygon) {
        return mapData;
    }

    const reach = await reachableArea(question, mapData);
    throwIfAborted(options.signal);
    if (!reach.base) return null;

    return clipCell(correctPolygon, reach);
};
