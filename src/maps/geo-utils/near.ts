/** Small zones and areas with thousands of corners. */
import * as turf from "@turf/turf";
import type { Feature, MultiPolygon, Polygon } from "geojson";

/**
 * What of an area is in the box around a zone. An area can have thousands of
 * corners, of which few are near.
 */
export const partsNear = (
    area: Feature<Polygon | MultiPolygon>,
    zone: Feature<Polygon | MultiPolygon>,
) => {
    // Not along the edge of the zone itself
    const [w, s, e, n] = turf.bbox(zone);
    const { geometry } = turf.bboxClip(area, [
        w - 1e-4,
        s - 1e-4,
        e + 1e-4,
        n + 1e-4,
    ]) as Feature<Polygon | MultiPolygon>;
    return (
        geometry.type === "Polygon"
            ? [geometry.coordinates]
            : geometry.coordinates
    )
        .filter((rings) => rings[0]?.length > 3)
        .map((rings) => rings.filter((ring) => ring.length > 3));
};

/** The part of a small zone in an area with many corners. */
export const zoneWithin = (
    zone: Feature<Polygon | MultiPolygon>,
    area: Feature<Polygon | MultiPolygon>,
) => {
    const near = partsNear(area, zone);
    return near.length === 0
        ? null
        : turf.intersect(
              turf.featureCollection<Polygon | MultiPolygon>([
                  zone,
                  turf.multiPolygon(near),
              ]),
          );
};

/** The part of a small zone outside of areas with many corners. */
export const zoneOutside = (
    zone: Feature<Polygon | MultiPolygon>,
    areas: Feature<Polygon | MultiPolygon>[],
) => {
    const near = areas
        .map((area) => partsNear(area, zone))
        .filter((parts) => parts.length > 0);
    return near.length === 0
        ? zone
        : turf.difference(
              turf.featureCollection<Polygon | MultiPolygon>([
                  zone,
                  ...near.map((parts) => turf.multiPolygon(parts)),
              ]),
          );
};

/** Whether a point is this near to the edge of an area, on either side. */
export const isNearEdge = (
    [lng, lat]: number[],
    { geometry }: Feature<Polygon | MultiPolygon>,
    metres: number,
) => {
    const scale = Math.cos((lat * Math.PI) / 180);
    const limit2 = (metres / 111_200) ** 2;
    const rings =
        geometry.type === "Polygon"
            ? geometry.coordinates
            : geometry.coordinates.flat();
    return rings.some((ring) =>
        ring.some(([bx, by], i) => {
            if (i === 0) return false;
            const x = (ring[i - 1][0] - lng) * scale;
            const y = ring[i - 1][1] - lat;
            const dx = (bx - lng) * scale - x;
            const dy = by - lat - y;
            const t = Math.max(
                0,
                Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)),
            );
            return (x + t * dx) ** 2 + (y + t * dy) ** 2 < limit2;
        }),
    );
};
