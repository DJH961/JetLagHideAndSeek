import * as turf from "@turf/turf";
import _ from "lodash";

import { hiderMode } from "@/lib/context";
import {
    findTentacleLocations,
    type RequestOptions,
    throwIfAborted,
} from "@/maps/api";
import {
    arcBuffer,
    arcDistance,
    geoSpatialVoronoi,
    safeUnion,
} from "@/maps/geo-utils";
import type { TentacleQuestion, Units } from "@/maps/schema";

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
            : await findTentacleLocations(question, undefined, options);
    throwIfAborted(options.signal);
    return points;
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

export const adjustPerTentacle = async (
    question: TentacleQuestion,
    mapData: any,
    options: RequestOptions = {},
) => {
    if (mapData === null) return;
    if (question.location === false) {
        throw new Error("Must have a location");
    }

    const points = await loadPoints(question, options);
    if (points.features.length === 0) return mapData;

    const voronoi = geoSpatialVoronoi(points);

    const correctPolygon =
        question.location &&
        findChosenCell(voronoi.features, question.location);
    if (!correctPolygon) {
        return mapData;
    }

    const circle = await arcBuffer(
        turf.featureCollection([turf.point([question.lng, question.lat])]),
        question.radius,
        question.unit,
    );
    throwIfAborted(options.signal);

    return turf.intersect(
        turf.featureCollection([safeUnion(mapData), correctPolygon, circle]),
    );
};

export const hiderifyTentacles = async (
    question: TentacleQuestion,
    options: RequestOptions = {},
) => {
    const $hiderMode = hiderMode.get();
    if ($hiderMode === false) {
        return question;
    }

    const points = await loadPoints(question, options);

    const voronoi = geoSpatialVoronoi(points);

    const hider = turf.point([$hiderMode.longitude, $hiderMode.latitude]);
    const location = turf.point([question.lng, question.lat]);

    if ((await arcDistance(hider, location, question.unit)) > question.radius) {
        question.location = false;
        return question;
    }

    let correctLocation: any = null;

    const correctPolygon = voronoi.features.find(
        (feature: any, index: number) => {
            const pointIn =
                turf.booleanPointInPolygon(hider, feature.geometry) || false;

            if (pointIn) {
                correctLocation = points.features[index];
            }
            return pointIn;
        },
    );

    if (!correctPolygon) {
        return question;
    }

    question.location = correctLocation!;
    return question;
};

export const tentaclesPlanningPolygon = async (
    question: TentacleQuestion,
    options: RequestOptions = {},
) => {
    const points = await loadPoints(question, options);

    const voronoi = geoSpatialVoronoi(points);
    const circle = await arcBuffer(
        turf.featureCollection([turf.point([question.lng, question.lat])]),
        question.radius,
        question.unit,
    );

    const interiorVoronoi = voronoi.features
        .map((feature) =>
            turf.intersect(turf.featureCollection([feature, circle])),
        )
        .filter((feature) => feature !== null);

    return turf.combine(
        turf.featureCollection(
            interiorVoronoi
                .map((x: any) => turf.polygonToLine(x))
                .flatMap((line) =>
                    line.type === "FeatureCollection" ? line.features : [line],
                ),
        ),
    );
};
