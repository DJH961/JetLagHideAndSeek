import * as units from "@arcgis/core/core/units.js";
import * as geodesicBufferOperator from "@arcgis/core/geometry/operators/geodesicBufferOperator.js";
import * as geodeticDistanceOperator from "@arcgis/core/geometry/operators/geodeticDistanceOperator.js";
import * as unionOperator from "@arcgis/core/geometry/operators/unionOperator.js";
import Point from "@arcgis/core/geometry/Point.js";
import * as geometryJsonUtils from "@arcgis/core/geometry/support/jsonUtils.js";
import * as unionTypes from "@arcgis/core/unionTypes.js";
import { arcgisToGeoJSON, geojsonToArcGIS } from "@terraformer/arcgis";
import * as turf from "@turf/turf";
import type {
    Feature,
    FeatureCollection,
    Geometry,
    MultiPolygon,
    Polygon,
} from "geojson";

import { BLANK_GEOJSON } from "@/maps/api";

import type { Position } from "./plane";
import { cutHoles } from "./rings";
import { signedArea } from "./shrink";

export { geoSpatialVoronoi } from "@/maps/geo-utils/voronoi";

export const safeUnion = (input: FeatureCollection<Polygon | MultiPolygon>) => {
    if (input.features.length === 1) return input.features[0];
    const union = turf.union(input);
    if (union) return union;
    throw new Error("No features");
};

export const holedMask = (
    input:
        | Feature<Polygon | MultiPolygon>
        | FeatureCollection<Polygon | MultiPolygon>,
) => {
    return turf.difference(
        turf.featureCollection([
            BLANK_GEOJSON.features[0] as Feature<Polygon>,
            "features" in input ? safeUnion(input) : input,
        ]),
    );
};

/**
 * The same for an area which is already free of overlaps, by turning its rings
 * around. With thousands of corners the general way takes seconds on a phone.
 */
export const quickMask = ({
    geometry,
}: Feature<Polygon | MultiPolygon>): Feature<MultiPolygon> => {
    const polygons =
        geometry.type === "Polygon"
            ? [geometry.coordinates]
            : geometry.coordinates;
    return turf.multiPolygon(
        cutHoles(
            [
                BLANK_GEOJSON.features[0].geometry.coordinates[0],
                ...polygons.flatMap((rings) => rings.slice(1)),
            ],
            polygons.map((rings) => rings[0]),
        ),
    );
};

/**
 * One area out of many polygons on a flat map in metres, each given without its
 * last corner. Far faster than `turf.union` for thousands which touch.
 */
export const flatUnion = (polygons: Position[][]): Position[][][] => {
    const joined = unionOperator.executeMany(
        polygons.map((ring) =>
            geometryJsonUtils.fromJSON({
                rings: [[...ring, ring[0]]],
                spatialReference: { wkid: 3857 },
            }),
        ) as unionTypes.GeometryUnion[],
    ) as { rings?: Position[][] } | null;
    // Slivers between two neighbors are no gaps
    const rings = (joined?.rings ?? []).filter(
        (ring) => ring.length > 3 && Math.abs(signedArea(ring as any)) > 1,
    );
    // Holes run the other way round than outlines, of which the largest is one
    const area = (ring: Position[]) => signedArea(ring as any);
    const largest = rings.reduce(
        (max, ring) =>
            Math.abs(area(ring)) > Math.abs(max) ? area(ring) : max,
        0,
    );
    const isOutline = (ring: Position[]) => area(ring) > 0 === largest > 0;
    return cutHoles(
        rings.filter(isOutline) as any,
        rings.filter((x) => !isOutline(x)) as any,
    ) as Position[][][];
};

export const modifyMapData = (
    mapData: FeatureCollection<Polygon | MultiPolygon>,
    modifications:
        | FeatureCollection<Polygon | MultiPolygon>
        | Feature<Polygon | MultiPolygon>,
    withinModifications: boolean,
) => {
    const safeModifications =
        "features" in modifications ? safeUnion(modifications) : modifications;

    if (withinModifications) {
        return turf.intersect(
            turf.featureCollection([safeUnion(mapData), safeModifications]),
        );
    }
    return turf.intersect(
        turf.featureCollection([
            safeUnion(mapData),
            holedMask(safeModifications)!,
        ]),
    );
};

const DEFAULT_BUFFER_UNIT = "miles";
const DEFAULT_DISTANCE_UNIT = "kilometers";

const toArcGISGeometry = (geometry: Feature | Geometry) =>
    geometryJsonUtils.fromJSON(
        geojsonToArcGIS("geometry" in geometry ? geometry.geometry : geometry),
    ) as unionTypes.GeometryUnion;

/**
 * Only the lines which may be the nearest ones to a point. The exact distance
 * to thousands of lines takes a while, and most are clearly too far away.
 */
const nearLines = (from: Feature | Geometry, to: Feature | Geometry) => {
    const point = "geometry" in from ? from.geometry : from;
    const target = "geometry" in to ? to.geometry : to;
    if (
        point.type !== "Point" ||
        (target.type !== "LineString" && target.type !== "MultiLineString")
    ) {
        return to;
    }
    const lines =
        target.type === "LineString"
            ? [target.coordinates]
            : target.coordinates;
    if (lines.reduce((sum, line) => sum + line.length, 0) < 100) return to;

    const [lng, lat] = point.coordinates;
    /** In metres, right to well under a percent. */
    const away = ([ax, ay]: number[], [bx, by]: number[]) => {
        const middle =
            (lat +
                Math.max(Math.min(lat, Math.max(ay, by)), Math.min(ay, by))) /
            2;
        const scale = Math.cos((middle * Math.PI) / 180);
        const x = (ax - lng) * scale;
        const y = ay - lat;
        const dx = (bx - ax) * scale;
        const dy = by - ay;
        const length2 = dx * dx + dy * dy;
        const t = length2
            ? Math.max(0, Math.min(1, -(x * dx + y * dy) / length2))
            : 0;
        return Math.hypot(x + t * dx, y + t * dy) * 111_200;
    };
    let nearest = Infinity;
    const all: { a: number[]; b: number[]; metres: number }[] = [];
    for (const line of lines) {
        for (let i = 1; i < line.length; i++) {
            const metres = away(line[i - 1], line[i]);
            if (metres < nearest) nearest = metres;
            if (metres <= nearest * 1.02 + 10) {
                all.push({ a: line[i - 1], b: line[i], metres });
            }
        }
    }
    return turf.multiLineString(
        all
            .filter((x) => x.metres <= nearest * 1.02 + 10)
            .map(({ a, b }) => [a, b]),
    );
};

export const arcDistance = (
    first: Feature | Geometry,
    second: Feature | Geometry,
    unit: units.LengthUnit & turf.Units = DEFAULT_DISTANCE_UNIT,
) =>
    geodeticDistanceOperator
        .load()
        .then(() =>
            geodeticDistanceOperator.execute(
                toArcGISGeometry(first),
                toArcGISGeometry(nearLines(first, second)),
                { unit },
            ),
        );

export const arcBuffer = (
    geometry: FeatureCollection,
    distance: number,
    unit: units.LengthUnit & turf.Units = DEFAULT_BUFFER_UNIT,
) => {
    const arcgisGeometry = geometry.features.map((x) =>
        geometryJsonUtils.fromJSON(geojsonToArcGIS(x.geometry)),
    ) as unionTypes.GeometryUnion[];

    return innateArcBuffer(arcgisGeometry, distance, unit);
};

const innateArcBuffer = async (
    arcgisGeometry: unionTypes.GeometryUnion[],
    distance: number,
    unit: units.LengthUnit & turf.Units = DEFAULT_BUFFER_UNIT,
) => {
    await geodesicBufferOperator.load();

    const bufferedGeometry = geodesicBufferOperator.executeMany(
        arcgisGeometry,
        Array(arcgisGeometry.length).fill(distance),
        {
            union: true,
            unit: unit,
            maxDeviation: turf.convertLength(3, "feet", unit),
        },
    );

    return turf.combine(
        turf.featureCollection([
            turf.feature(arcgisToGeoJSON(bufferedGeometry[0] as any)),
        ]) as any,
    ).features[0] as Feature<MultiPolygon>;
};

export const arcBufferToPoint = async (
    geometry: FeatureCollection,
    lat: number,
    lng: number,
) => {
    const point = new Point({
        latitude: lat,
        longitude: lng,
    });

    const arcgisGeometry = geometry.features.map((x) =>
        geometryJsonUtils.fromJSON(geojsonToArcGIS(x.geometry)),
    ) as unionTypes.GeometryUnion[];

    await geodeticDistanceOperator.load();

    const distances = arcgisGeometry.map((x) =>
        geodeticDistanceOperator.execute(x, point, {
            unit: DEFAULT_BUFFER_UNIT,
        }),
    );

    return innateArcBuffer(arcgisGeometry, Math.min(...distances));
};
