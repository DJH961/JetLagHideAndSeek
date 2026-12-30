/** Draws where this phone has been in the zone, softly and without a rush. */
import * as L from "leaflet";

import {
    endgameWalk,
    partsOf,
    showWalk,
    startEndgameWalk,
    type Step,
} from "@/lib/endgameWalk";
import { needsBright } from "@/lib/mapStyle";
import { searchState, stationSearch } from "@/lib/searchStation";

const PANE = "jl-walk";
/** About as wide as one sees while walking. */
const WIDTH_M = 16;
/** Wide and faint to narrow: a soft edge, stronger with every visit. */
const GLOW: [share: number, opacity: number][] = [
    [1, 0.08],
    [0.72, 0.09],
    [0.46, 0.1],
];
/** The way to a new position is drawn this slowly. */
const GROW_MS = 2500;

const still = () =>
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export const attachWalk = (map: L.Map) => {
    startEndgameWalk();
    // Above the shade, below the stations and pins
    const pane = map.createPane(PANE);
    pane.style.zIndex = "405";
    pane.style.pointerEvents = "none";

    const layers = L.layerGroup().addTo(map);
    let drawn: { count: number; first: string; lines: L.Polyline[] }[] = [];
    let frame = 0;

    const widthNow = () => {
        const { lat } = map.getCenter();
        const metres =
            (40075016.7 * Math.cos((lat * Math.PI) / 180)) /
            (256 * 2 ** map.getZoom());
        return Math.min(Math.max(WIDTH_M / metres, 7), 44);
    };
    const points = (part: Step[]) => {
        const list = part.map(([lat, lng]): L.LatLngTuple => [lat, lng]);
        // One place alone is a dot
        return list.length === 1 ? [list[0], list[0]] : list;
    };
    const linesOf = (part: Step[]) => {
        const color = needsBright.get() ? "#7FDCE0" : "#0B6E78";
        const width = widthNow();
        const line = (weight: number, opacity: number) =>
            L.polyline(points(part), {
                pane: PANE,
                interactive: false,
                smoothFactor: 0,
                noClip: true,
                color,
                weight,
                opacity,
            }).addTo(layers);
        return [
            ...GLOW.map(([share, opacity]) => line(width * share, opacity)),
            line(1.75, 0.6),
        ];
    };

    const clear = () => {
        cancelAnimationFrame(frame);
        layers.clearLayers();
        drawn = [];
    };

    /** Lets the newest part grow to its new end. */
    const grow = (lines: L.Polyline[], part: Step[]) => {
        const all = points(part);
        const [from, to] = all.slice(-2);
        const start = performance.now();
        const step = (now: number) => {
            const share = Math.min((now - start) / GROW_MS, 1);
            const eased = share * (2 - share);
            const tip: L.LatLngTuple = [
                from[0] + (to[0] - from[0]) * eased,
                from[1] + (to[1] - from[1]) * eased,
            ];
            for (const line of lines) {
                line.setLatLngs([...all.slice(0, -1), tip]);
            }
            if (share < 1) frame = requestAnimationFrame(step);
        };
        step(start);
    };

    const draw = () => {
        const search = stationSearch.get();
        if (
            !showWalk.get() ||
            !search ||
            search.hider ||
            searchState.get()?.state !== "ready"
        ) {
            clear();
            return;
        }
        const parts = partsOf(endgameWalk.get().steps);
        const firstOf = (part: Step[]) => part[0].join();
        // Anything but more of the same way: from the start
        const fits =
            drawn.length <= parts.length &&
            drawn.every(
                ({ count, first }, i) =>
                    first === firstOf(parts[i]) && count <= parts[i].length,
            );
        const fresh = !fits || drawn.length === 0;
        if (!fits) clear();
        cancelAnimationFrame(frame);
        parts.forEach((part, i) => {
            const old = drawn[i];
            if (old && old.count === part.length) {
                // Where it was still growing
                old.lines.forEach((line) => line.setLatLngs(points(part)));
                return;
            }
            const lines = old?.lines ?? linesOf(part);
            drawn[i] = { count: part.length, first: firstOf(part), lines };
            const last = i === parts.length - 1;
            if (last && !fresh && part.length > 1 && !still()) {
                grow(lines, part);
            } else lines.forEach((line) => line.setLatLngs(points(part)));
        });
    };
    const again = () => {
        clear();
        draw();
    };
    const resize = () => {
        const width = widthNow();
        for (const { lines } of drawn) {
            GLOW.forEach(([share], i) =>
                lines[i].setStyle({ weight: width * share }),
            );
        }
    };

    const stops = [
        endgameWalk.listen(draw),
        showWalk.listen(draw),
        stationSearch.listen(draw),
        searchState.listen(draw),
        needsBright.listen(again),
    ];
    map.on("zoomend", resize);
    draw();
    return () => {
        stops.forEach((stop) => stop());
        map.off("zoomend", resize);
        clear();
        layers.remove();
    };
};
