/** Pieces of land out of the world map. Pure, so that a worker can run it. */
import * as turf from "@turf/turf";
import type { Position } from "geojson";

import {
    type Box,
    nearestRegion,
    nearestShape,
    type Shape,
} from "@/maps/nearestShape";

/** The borders of a TopoJSON file, which countries share with each other. */
export const readTopology = (topology: any) => {
    const { scale, translate } = topology.transform;
    const arcs: Position[][] = topology.arcs.map((arc: number[][]) => {
        let [x, y] = [0, 0];
        return arc.map(([dx, dy]) => {
            x += dx;
            y += dy;
            return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
        });
    });
    const ring = (list: number[]) => {
        const points: Position[] = [];
        for (const index of list) {
            // Backwards for ~index; the first corner is the last one before
            const arc = index < 0 ? [...arcs[~index]].reverse() : arcs[index];
            for (let i = points.length ? 1 : 0; i < arc.length; i++) {
                points.push(arc[i]);
            }
        }
        return points;
    };
    const polygons = (geometry: any): Position[][][] =>
        (geometry.type === "Polygon"
            ? [geometry.arcs]
            : geometry.type === "MultiPolygon"
              ? geometry.arcs
              : []
        ).map((rings: number[][]) => rings.map(ring));
    return polygons;
};

let land: Shape[] | undefined;
const shapesOf = (file: string) => {
    if (land) return land;
    const topology = JSON.parse(file);
    const polygons = readTopology(topology);
    const { land: all } = topology.objects;
    land = (all.geometries ?? [all])
        .flatMap(polygons)
        .map((rings: Position[][]) => ({
            name: "The same land",
            polygons: [rings],
        })) as Shape[];
    return land;
};

/** What of the box is on the same land as the pin, and how large that is. */
export const landAt = (
    file: string,
    box: Box,
    pin: { lat: number; lng: number },
) => {
    const shapes = shapesOf(file);
    const found = nearestShape(shapes, pin);
    if (!found) return null;
    return {
        region: nearestRegion(shapes, box, pin, { exact: true }),
        km2: turf.area(turf.multiPolygon(found.shape.polygons)) / 1e6,
    };
};
