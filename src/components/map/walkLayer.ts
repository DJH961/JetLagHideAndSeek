/** Draws where this phone has been in the zone, and how long ago. */
import * as L from "leaflet";
import { atom } from "nanostores";

import { endgameWalk, showWalk, startEndgameWalk } from "@/lib/endgameWalk";
import { mapPick } from "@/lib/mapOverlays";
import { needsBright } from "@/lib/mapStyle";
import { searchState, stationSearch } from "@/lib/searchStation";
import {
    type Curve,
    curvesOf,
    marksOf,
    partOf,
    sizesAt,
} from "@/lib/walkMarks";
import { snapped, streetNet } from "@/lib/walkSnap";
import { startWalkStreets, walkStreets } from "@/lib/walkStreets";
import {
    flatMap,
    smooth,
    type Trail,
    trailOf,
    visitsAt,
    waysOf,
    withoutStays,
} from "@/lib/walkTrail";

import { ageOf, shadeNumber, shadeOf, spanOf, WALK_LOOK } from "./walkLook";

/** Whether there is a trail on the map now, for its legend. */
export const walkOnMap = atom(false);
/** How many minutes back its colours go. */
export const walkMinutes = atom(0);

const PANE = "jl-walk";
const CHIP_PANE = "jl-walk-numbers";
/** How far beside the line a finger still means it. */
const TAP_PX = 18;
const AGAIN_MS = 60_000;

type Point = { x: number; y: number };

/** Lines in pixels of the whole world, exact: Leaflet itself rounds them. */
const Ink = L.Path.extend({
    lines: [] as Point[][],
    initialize(options: L.PathOptions) {
        L.Util.setOptions(this, {
            interactive: false,
            fill: false,
            ...options,
        });
    },
    _project() {},
    _update() {
        const { _map: map, _renderer: renderer } = this as any;
        if (!map) return;
        const origin = map.getPixelOrigin();
        const { min, max } = renderer._bounds;
        const place = ({ x, y }: Point) =>
            `${(x - origin.x).toFixed(1)} ${(y - origin.y).toFixed(1)}`;
        const seen = (this as any).lines.filter((line: Point[]) => {
            const xs = line.map((p) => p.x - origin.x);
            const ys = line.map((p) => p.y - origin.y);
            return (
                Math.max(...xs) > min.x - 20 &&
                Math.min(...xs) < max.x + 20 &&
                Math.max(...ys) > min.y - 20 &&
                Math.min(...ys) < max.y + 20
            );
        });
        renderer._setPath(
            this,
            seen
                .map((line: Point[]) =>
                    // A place alone is a dot
                    line.length === 1
                        ? `M${place(line[0])}h0`
                        : `M${line.map(place).join("L")}`,
                )
                .join("") || "M0 0",
        );
    },
}) as unknown as new (options: L.PathOptions) => L.Path;

/** When every edge was walked last, for both of its ends. */
const timesOf = ({ lines, edges, at }: Trail) => {
    const times = new Map<number, [a: number | null, b: number | null]>();
    for (const line of lines) {
        for (let i = 1; i < line.length; i++) {
            const [from, to] = [line[i - 1], line[i]];
            const id = at[from.node].find(
                (x) => edges[x].a === to.node || edges[x].b === to.node,
            );
            if (id === undefined) continue;
            times.set(
                id,
                edges[id].a === from.node ? [from.t, to.t] : [to.t, from.t],
            );
        }
    }
    return times;
};

/** Pieces of two shades lie on each other for so much, without a gap. */
const LAP_PX = 0.6;

/** The lines cut where the shade changes, the oldest first. */
const piecesOf = (
    trail: Trail,
    curves: Curve[],
    /** How far a line goes on above the ends of others. */
    reach: number,
    shade: (time: number | null) => number,
    nodePoint: (node: number) => Point,
) => {
    const times = timesOf(trail);
    const shadeOfEdge = (id: number) => {
        const [a, b] = times.get(id) ?? [null, null];
        return shade(a === null || b === null ? (a ?? b) : (a + b) / 2);
    };
    const byShade = new Map<number, Point[][]>();
    const add = (key: number, line: Point[]) => {
        const list = byShade.get(key);
        if (list) list.push(line);
        else byShade.set(key, [line]);
    };
    /** Where a line ends at another one, that one goes on above it. */
    const over = new Map<number, Point[][]>();
    const ends = new Set<number>();
    trail.strokes.forEach(({ nodes }) => {
        for (const node of [nodes[0], nodes[nodes.length - 1]]) {
            if (trail.at[node].length > 2) ends.add(node);
        }
    });
    trail.strokes.forEach(({ nodes, edges }, k) => {
        const curve = curves[k];
        let from = 0;
        let now = shadeOfEdge(edges[0]);
        add(now, [curve.points[0]]);
        edges.forEach((id, i) => {
            const next =
                i + 1 < edges.length ? shadeOfEdge(edges[i + 1]) : null;
            if (next === now) return;
            const to = curve.placeOf(i + 1);
            add(now, partOf(curve, from - LAP_PX, to + LAP_PX));
            from = to;
            if (next !== null) now = next;
        });
        add(now, [curve.points[curve.points.length - 1]]);
        nodes.slice(1, -1).forEach((node, i) => {
            if (!ends.has(node)) return;
            const s = curve.placeOf(i + 1);
            for (const [id, from, to] of [
                [edges[i], s - reach, s],
                [edges[i + 1], s, s + reach],
            ]) {
                const key = shadeOfEdge(id);
                const line = partOf(curve, from, to);
                over.set(key, [...(over.get(key) ?? []), line]);
            }
        });
    });
    for (const { node, t } of trail.lines
        .filter((line) => line.length === 1)
        .flat()) {
        add(shade(t), [nodePoint(node)]);
    }
    const oldestFirst = (list: typeof byShade) =>
        [...list].sort(([a], [b]) => b - a);
    return { byShade: oldestFirst(byShade), over: oldestFirst(over) };
};

const clock = (seconds: number) =>
    new Date(seconds * 1000).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
    });

/** "Here at 21:14 and 21:52", or how often if the times are not known. */
export const visitsText = (visits: (number | null)[], write = clock) => {
    const times = visits.filter((x) => x !== null).map(write);
    const unknown = visits.length - times.length;
    if (times.length === 0) {
        return visits.length === 1
            ? "Here once, time not known"
            : `Here ${visits.length} times, times not known`;
    }
    const list = [
        ...(unknown
            ? [`${unknown === 1 ? "once" : `${unknown} times`} before`]
            : []),
        ...times.map((x) => (unknown ? `at ${x}` : x)),
    ];
    const last = list.pop();
    return `Here ${unknown ? "" : "at "}${list.length ? `${list.join(", ")} and ` : ""}${last}`;
};

export const attachWalk = (map: L.Map) => {
    startEndgameWalk();
    const stopStreets = startWalkStreets();
    // Above the shade, below the stations and pins
    for (const [name, index] of [
        [PANE, "405"],
        [CHIP_PANE, "406"],
    ]) {
        const pane = map.createPane(name);
        pane.style.zIndex = index;
        pane.style.pointerEvents = "none";
    }
    const renderer = L.svg({ pane: PANE, padding: 0.3 });
    const layers = L.layerGroup().addTo(map);

    /** Only worked out again when the walk or the streets change. */
    let known: {
        steps: unknown;
        streets: unknown;
        trail: Trail;
        flat: ReturnType<typeof flatMap>;
    } | null = null;
    let net: {
        of: unknown;
        origin: string;
        net: ReturnType<typeof streetNet>;
    } | null = null;

    const trailNow = () => {
        const { steps } = endgameWalk.get();
        const streets = walkStreets.get();
        if (known?.steps === steps && known.streets === streets) return known;
        const [lat, lng] = steps[0];
        const flat = flatMap(lat, lng);
        const origin = `${lat},${lng}`;
        if (net?.of !== streets || net.origin !== origin) {
            const lists = streets.map((line) =>
                line.map(([a, b]) => flat.to(a, b)),
            );
            net = { of: streets, origin, net: streetNet(lists) };
        }
        const laid = streets.length ? net.net : null;
        const ways = waysOf(steps, flat.to).map((way) =>
            snapped(smooth(withoutStays(way)), laid),
        );
        known = { steps, streets, trail: trailOf(ways), flat };
        return known;
    };

    const isShown = () => {
        const search = stationSearch.get();
        return (
            showWalk.get() &&
            !!search &&
            !search.hider &&
            searchState.get()?.state === "ready" &&
            endgameWalk.get().steps.length > 0
        );
    };

    const ink = (
        color: string,
        weight: number,
        lines: Point[][],
        more = {},
    ) => {
        if (!lines.length) return;
        const path = new Ink({ pane: PANE, renderer, color, weight, ...more });
        (path as any).lines = lines;
        layers.addLayer(path);
    };

    const draw = () => {
        layers.clearLayers();
        const shown = isShown();
        walkOnMap.set(shown);
        if (!shown) return;
        const { trail, flat } = trailNow();
        const look = needsBright.get() ? WALK_LOOK.dark : WALK_LOOK.light;
        const zoom = map.getZoom();
        const sizes = sizesAt(zoom);
        const points = trail.nodes.map(({ x, y }) =>
            map.project(flat.back(x, y), zoom),
        );
        const now = Date.now() / 1000;
        const span = spanOf(endgameWalk.get().steps[0][3], now);
        walkMinutes.set(Math.round(span / 60));
        const curves = curvesOf(trail, points, sizes);
        const { byShade, over } = piecesOf(
            trail,
            curves,
            sizes.core * 1.2,
            (time) => shadeNumber(time, now, span),
            (node) => points[node],
        );
        const { core } = sizes;
        const butt = { opacity: 1, lineCap: "butt" };
        ink(
            look.rim,
            core + look.rimWidth * 2,
            byShade.flatMap(([, lines]) => lines),
            { opacity: look.rimOpacity },
        );
        for (const [weight, colors] of [
            [core + look.edgeWidth * 2, look.edge],
            [core, look.core],
        ] as const) {
            for (const [shade, lines] of byShade) {
                const color = shadeOf(colors, ageOf(shade));
                const isDot = (line: Point[]) => line.length === 1;
                ink(
                    color,
                    weight,
                    lines.filter((x) => !isDot(x)),
                    butt,
                );
                ink(color, weight, lines.filter(isDot), { opacity: 1 });
            }
        }
        for (const [shade, lines] of over) {
            ink(shadeOf(look.core, ageOf(shade)), core, lines, butt);
        }
        const search = searchState.get();
        const dots =
            search?.state === "ready"
                ? search.locations.map((x) => map.project([x.lat, x.lng], zoom))
                : [];
        const { lanes, bars, chips } = marksOf(trail, curves, sizes, dots);
        ink(look.lane, sizes.lane, lanes, butt);
        ink(look.lane, look.edgeWidth, bars, butt);
        const { width, height } = sizes.chip;
        for (const { x, y, times } of chips) {
            const icon = L.divIcon({
                className: "jl-walk-chip",
                iconSize: [width, height],
                html: `<span style="font-size:${(height * 0.8).toFixed(1)}px">${times}×</span>`,
            });
            layers.addLayer(
                L.marker(map.unproject([x, y], zoom), {
                    icon,
                    pane: CHIP_PANE,
                    interactive: false,
                    keyboard: false,
                }),
            );
        }
    };

    let took = 0;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    let moving = false;
    /** A new position can wait: a long walk must not hold up a slow phone. */
    const drawSoon = () => {
        if (endgameWalk.get().steps.length < 2) return draw();
        if (waiting !== undefined) return;
        const run = () => {
            waiting = undefined;
            if (moving) {
                waiting = setTimeout(run, 300);
                return;
            }
            const start = performance.now();
            draw();
            took = performance.now() - start;
        };
        waiting = setTimeout(run, took * 20);
    };
    const onMove = () => (moving = true);
    const onStill = () => (moving = false);

    const onClick = ({ latlng, originalEvent }: L.LeafletMouseEvent) => {
        if (!walkOnMap.get() || mapPick.get().pick || !known) return;
        const target = originalEvent?.target as Element | null;
        if (target?.closest?.(".leaflet-marker-icon")) return;
        const { x, y } = known.flat.to(latlng.lat, latlng.lng);
        const pixel = map.distance(
            latlng,
            map.unproject(
                map.project(latlng, map.getZoom()).add([1, 0]),
                map.getZoom(),
            ),
        );
        const visits = visitsAt(known.trail, x, y, TAP_PX * pixel);
        if (!visits) return;
        const node = document.createElement("div");
        node.className = "jl-popup";
        node.textContent = visitsText(visits);
        L.popup({ minWidth: 60 })
            .setLatLng(latlng)
            .setContent(node)
            .openOn(map);
    };

    const stops = [
        endgameWalk.listen(drawSoon),
        ...[showWalk, stationSearch, searchState, needsBright, walkStreets].map(
            (store) =>
                (store as { listen: (run: () => void) => () => void }).listen(
                    draw,
                ),
        ),
    ];
    // It gets lighter with time
    const timer = setInterval(() => {
        if (walkOnMap.get() && !document.hidden) draw();
    }, AGAIN_MS);
    map.on("zoomend", draw);
    map.on("click", onClick);
    map.on("movestart", onMove);
    map.on("moveend", onStill);
    draw();
    return () => {
        stops.forEach((stop) => stop());
        stopStreets();
        clearInterval(timer);
        map.off("zoomend", draw);
        map.off("click", onClick);
        map.off("movestart", onMove);
        map.off("moveend", onStill);
        clearTimeout(waiting);
        layers.remove();
        renderer.remove();
        walkOnMap.set(false);
    };
};
