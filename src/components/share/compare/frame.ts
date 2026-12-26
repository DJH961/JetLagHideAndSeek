/** Longitude and latitude to the coordinates of a small SVG picture. */
import * as turf from "@turf/turf";

export const WIDTH = 100;
export const HEIGHT = 80;
const PADDING = 6;
/** Points closer together than this, in picture units, are not told apart. */
const DETAIL = 0.7;

export type Position = [number, number];
export type Project = (position: number[]) => Position;

/**
 * One view for both pictures of a pair. Areas which are small next to the game
 * area are zoomed to, so that their difference can be seen.
 */
export function frame(game: any, areas: any[], points: Position[]): Project {
    const size = ([w, s, e, n]: number[]) => (e - w) * (n - s);
    const whole = turf.bbox(game);
    const boxes = areas.filter(Boolean).map((area) => turf.bbox(area));
    const zoom =
        boxes.length > 0 && boxes.every((b) => size(b) < size(whole) / 4);
    const corners = (zoom ? boxes : [whole]).flatMap(([w, s, e, n]) => [
        [w, s],
        [e, n],
    ]);
    const all = [...corners, ...points];
    const west = Math.min(...all.map((p) => p[0]));
    const east = Math.max(...all.map((p) => p[0]));
    const south = Math.min(...all.map((p) => p[1]));
    const north = Math.max(...all.map((p) => p[1]));
    // A degree of longitude is shorter than one of latitude
    const narrow = Math.cos((((south + north) / 2) * Math.PI) / 180);
    const scale = Math.min(
        (WIDTH - 2 * PADDING) / Math.max((east - west) * narrow, 1e-6),
        (HEIGHT - 2 * PADDING) / Math.max(north - south, 1e-6),
    );
    return ([lng, lat]) => [
        WIDTH / 2 + (lng - (west + east) / 2) * narrow * scale,
        HEIGHT / 2 - (lat - (south + north) / 2) * scale,
    ];
}

/** SVG path data for polygons, thinned to what the picture can show. */
export function path(area: any, project: Project): string {
    const features = area?.features ?? (area ? [area] : []);
    let result = "";
    for (const feature of features) {
        const { type, coordinates } = feature.geometry;
        const polygons = type === "Polygon" ? [coordinates] : coordinates;
        for (const ring of polygons.flat()) {
            const kept: Position[] = [];
            for (const position of ring) {
                const [x, y] = project(position);
                const last = kept.at(-1);
                if (!last || Math.hypot(x - last[0], y - last[1]) > DETAIL) {
                    kept.push([x, y]);
                }
            }
            if (kept.length < 3) continue;
            result += `M${kept
                .map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`)
                .join("L")}Z`;
        }
    }
    return result;
}
