/** Draws where this phone has been in the zone, and how long ago. */
import * as L from "leaflet";
import { atom } from "nanostores";

import { endgameWalk, showWalk, startEndgameWalk } from "@/lib/endgameWalk";
import { mapPick } from "@/lib/mapOverlays";
import { needsBright } from "@/lib/mapStyle";
import { searchState, stationSearch } from "@/lib/searchStation";
import { marksOf, sizesAt } from "@/lib/walkMarks";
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

import { ageOf, shadeNumber, shadeOf, WALK_LOOK } from "./walkLook";

/** Whether there is a trail on the map now, for its legend. */
export const walkOnMap = atom(false);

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

const between = (a: Point, b: Point) => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
});

/** The first pixels of a line, to go on below the next piece. */
const startOf = (line: Point[], length: number) => {
    const list: Point[] = [];
    let left = length;
    for (let i = 1; i < line.length && left > 0; i++) {
        const [a, b] = [line[i - 1], line[i]];
        const part = Math.hypot(b.x - a.x, b.y - a.y);
        const f = part > left ? left / part : 1;
        list.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
        left -= part;
    }
    return list;
};

/** The lines cut where the shade changes, and their open ends. */
const piecesOf = (
    { lines }: Trail,
    points: Point[],
    shade: (time: number | null) => number,
    under: number,
) => {
    const byShade = new Map<number, { pieces: Point[][]; ends: Point[][] }>();
    const of = (key: number) => {
        let found = byShade.get(key);
        if (!found) byShade.set(key, (found = { pieces: [], ends: [] }));
        return found;
    };
    for (const line of lines) {
        const parts: { shade: number; points: Point[] }[] = [];
        line.forEach(({ node, t }, i) => {
            const point = points[node];
            const now = shade(t);
            const part = parts[parts.length - 1];
            if (part?.shade === now) part.points.push(point);
            else if (!part) parts.push({ shade: now, points: [point] });
            else {
                // Halfway, where the line is straight: a clean cut
                const cut = between(points[line[i - 1].node], point);
                part.points.push(cut);
                parts.push({ shade: now, points: [cut, point] });
            }
        });
        const [first, last] = [parts[0], parts[parts.length - 1]];
        of(first.shade).ends.push([first.points[0]]);
        of(last.shade).ends.push([last.points[last.points.length - 1]]);
        parts.forEach((part, i) => {
            const next = parts[i + 1];
            if (next) part.points.push(...startOf(next.points, under));
            if (part.points.length > 1) of(part.shade).pieces.push(part.points);
        });
    }
    // The newest on top
    return [...byShade].sort(([a], [b]) => b - a);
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
        const pieces = piecesOf(
            trail,
            points,
            (time) => shadeNumber(time, now),
            sizes.core / 2 + 2,
        );
        const { core } = sizes;
        ink(
            look.rim,
            core + 4.4,
            trail.lines.map((line) => line.map(({ node }) => points[node])),
            { opacity: 1 },
        );
        for (const [weight, colors] of [
            [core + 2.2, look.edge],
            [core, look.core],
        ] as const) {
            for (const [shade, { pieces: lines, ends }] of pieces) {
                const color = shadeOf(colors, ageOf(shade));
                ink(color, weight, lines, { opacity: 1, lineCap: "butt" });
                ink(color, weight, ends, { opacity: 1 });
            }
        }
        const search = searchState.get();
        const dots =
            search?.state === "ready"
                ? search.locations.map((x) => map.project([x.lat, x.lng], zoom))
                : [];
        const { stripes, bars, chips } = marksOf(trail, points, sizes, dots);
        const lineOf = ([ax, ay, bx, by]: (typeof stripes)[number]) => [
            { x: ax, y: ay },
            { x: bx, y: by },
        ];
        ink(look.stripe, 1.2 + (core - 4.6) * 0.16, stripes.map(lineOf), {
            opacity: look.stripeOpacity,
            lineCap: "butt",
        });
        ink(look.stripe, 1.8 + (core - 4.6) * 0.16, bars.map(lineOf), {
            opacity: 1,
            lineCap: "butt",
        });
        const { width, height } = sizes.chip;
        for (const { x, y, times } of chips) {
            const icon = L.divIcon({
                className: `jl-walk-chip${needsBright.get() ? " jl-walk-chip-dark" : ""}`,
                iconSize: [width, height],
                html: `<span style="font-size:${(height * 0.72).toFixed(1)}px">${times}×</span>`,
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
