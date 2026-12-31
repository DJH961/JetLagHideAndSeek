import * as turf from "@turf/turf";
import * as L from "leaflet";

import { isDark } from "@/lib/appearance";
import type { OverlaySplit } from "@/lib/mapOverlays";

import { DARK_INK } from "./pinIcon";

const LIGHT = "#FFFFFF";

/** Fades away from the way travelled: up to so many of its lengths, so strong. */
const FADE: [number, number][] = [
    [0.5, 1],
    [1, 0.8],
    [2, 0.6],
    [4, 0.45],
    [Infinity, 0.3],
];

const latLng = ([lng, lat]: number[]): [number, number] => [lat, lng];

/** Zoomed out further, the text would only cover the pins. */
const ROOM_PX = 60;

const text = (
    map: L.Map,
    at: [number, number],
    label: string,
    hasRoom: () => boolean,
) => {
    const span = document.createElement("span");
    span.textContent = label;
    span.style.transform = "translate(-50%, -50%) translateY(28px)";
    const marker = L.marker(at, {
        pane: "jl-points",
        interactive: false,
        keyboard: false,
        zIndexOffset: -900,
        icon: L.divIcon({
            className: "jl-split-name",
            iconSize: [0, 0],
            html: span,
        }),
    });
    const fit = () => (span.hidden = !hasRoom());
    marker.on("add", fit);
    marker.on("add", () => map.on("zoomend", fit));
    marker.on("remove", () => map.off("zoomend", fit));
    return marker;
};

export const splitLayers = (
    map: L.Map,
    renderer: L.Renderer,
    { from, to, reach, way, plain, label, faint }: OverlaySplit,
): L.Layer[] => {
    const a = [from.lng, from.lat];
    const b = [to.lng, to.lat];
    const length = turf.distance(a, b);
    if (!(length > 0)) return [];
    const middle = turf.midpoint(a, b).geometry.coordinates;
    const bearing = turf.bearing(a, b);
    const dark = isDark.get();
    const ink = dark ? LIGHT : DARK_INK;
    const casing = dark ? DARK_INK : LIGHT;

    const under: L.Layer[] = [];
    const over: L.Layer[] = [];
    const line = (points: number[][], opacity: number, dashArray?: string) => {
        const add = (list: L.Layer[], options: L.PolylineOptions) =>
            list.push(
                L.polyline(points.map(latLng), {
                    renderer,
                    interactive: false,
                    // Round ends would show where the steps meet
                    lineCap: "butt",
                    ...options,
                }),
            );
        add(under, {
            color: casing,
            weight: faint ? 3 : 5,
            opacity: opacity * 0.75,
        });
        add(over, {
            color: ink,
            weight: faint ? 1.25 : 2,
            opacity,
            dashArray,
        });
    };

    const strength = faint ? 0.6 : 1;
    for (const side of [bearing - 90, bearing + 90]) {
        const at = (distance: number) =>
            turf.destination(middle, distance, side).geometry.coordinates;
        let start = 0;
        for (const [lengths, opacity] of FADE) {
            const end = Math.min(reach, lengths * length);
            if (end <= start) break;
            line(
                [at(start), at(end)],
                opacity * strength,
                faint ? "2 5" : undefined,
            );
            start = end;
        }
    }

    const layers = [...under, ...over];

    if (way) {
        under.length = over.length = 0;
        line([a, b], strength, faint ? "2 5" : "6 5");
        layers.push(...under, ...over, wayArrow(latLng(a), latLng(b), map));
    }
    if (way && faint) {
        // Where they are now
        layers.push(
            L.circleMarker(latLng(b), {
                renderer,
                interactive: false,
                radius: 4,
                stroke: false,
                fillColor: ink,
                fillOpacity: 0.8,
            }),
        );
    }
    // Where the way crosses it
    if (!plain) {
        layers.push(
            L.circleMarker(latLng(middle), {
                renderer,
                interactive: false,
                radius: faint ? 2.5 : 4,
                color: ink,
                weight: faint ? 1.25 : 2,
                fillColor: casing,
                fillOpacity: 1,
            }),
        );
    }
    const hasRoom = () =>
        map.project(latLng(a)).distanceTo(map.project(latLng(b))) >= ROOM_PX;
    // Below the marker of who travels
    if (label) layers.push(text(map, latLng(b), label, hasRoom));
    return layers;
};

/** An arrow past the middle, which stays free for the middle line. */
export const wayArrow = (
    from: [number, number],
    to: [number, number],
    map: L.Map,
) => {
    const a = map.project(from, 12);
    const b = map.project(to, 12);
    const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    const dark = isDark.get();
    return L.marker(map.unproject(a.add(b.subtract(a).multiplyBy(0.72)), 12), {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
            className: "jl-arrow",
            iconSize: [16, 16],
            html: `<svg width="16" height="16" viewBox="0 0 20 20" style="transform:rotate(${angle}deg)"><path d="M4 3l13 7-13 7 3-7Z" fill="${dark ? LIGHT : DARK_INK}" stroke="${dark ? DARK_INK : LIGHT}" stroke-width="1.5"/></svg>`,
        }),
    });
};
