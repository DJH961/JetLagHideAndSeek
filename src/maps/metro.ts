/**
 * Metro lines for the tentacle question: which of them come within reach of
 * the seekers, and where each is the nearest one. Only track inside the game
 * area counts. All distances are to the track, not to the stations.
 */
import * as turf from "@turf/turf";
import type { Feature, MultiPolygon } from "geojson";
import _ from "lodash";

import { mapGeoJSON, polyGeoJSON } from "@/lib/context";
import {
    CacheType,
    getOverpassData,
    type RequestOptions,
    throwIfAborted,
} from "@/maps/api";
import type { MapArea } from "@/maps/engine";
import { flatUnion } from "@/maps/geo-utils";
import { planeAround, type Position } from "@/maps/geo-utils/plane";
import { isInside, polygonsOf } from "@/maps/geo-utils/rings";
import type { Units } from "@/maps/schema";

import { refOf, tellApart } from "./lines";
import { createMemo } from "./questions/memo";

/**
 * The kinds of route which the app lists with the trains but which are none of
 * the ordinary railway. Trams and trains are kinds of their own.
 */
const METRO_ROUTES = ["subway", "light_rail"];
/** Not running (yet, or any more). */
const NOT_RUNNING = /proposed|construction|planned|disused|abandoned|closed/;

/** Metres of track looked at as one piece. */
const PIECE = 25;
/** Lines this close to each other share their track; all are the nearest. */
const SHARED = 35;
/** A stop this far from the track of its line shows a gap in the track. */
const GAP = 300;
/** Samples for the areas: metres apart, closer where another line is near. */
const WIDEST = 200;
const LOOK_AROUND = 1000;
/** Wider game areas are asked for around the seekers only. */
const WIDE_KM = 150;

export interface MetroQuestion {
    lat: number;
    lng: number;
    radius: number;
    unit: Units;
}

export interface MetroLine {
    /** Such as "subway U1". */
    id: string;
    name: string;
    /** Metres from the seekers. */
    distance: number;
    /** Its point closest to the seekers. */
    point: Position;
    /** False when the map lacks a part of its track. */
    complete: boolean;
}

interface Piece {
    a: Position;
    b: Position;
    mid: Position;
    /** The lines on this track or right beside it. */
    lines: number[];
}

export interface MetroNet {
    /** Those within reach, the closest first. */
    lines: MetroLine[];
    /** Those just outside the reach as well, for the warning at its edge. */
    near: MetroLine[];
    /** Track of the lines within reach; `lines` are places in that list. */
    pieces: Piece[];
    plane: ReturnType<typeof planeAround>;
    /** Metres. */
    reach: number;
}

/* Loading */

type Box = [number, number, number, number];

const boxAround = ([w, s, e, n]: number[], cell: number): Box =>
    [
        Math.floor(w / cell) * cell,
        Math.floor(s / cell) * cell,
        Math.ceil(e / cell) * cell,
        Math.ceil(n / cell) * cell,
    ].map((x) => Number(x.toFixed(2))) as Box;

const isWide = ([w, s, e, n]: number[]) =>
    Math.max(
        turf.distance([w, s], [w, n]),
        turf.distance([w, (s + n) / 2], [e, (s + n) / 2]),
    ) > WIDE_KM;

const metroQuery = ([w, s, e, n]: Box) =>
    `[out:json][timeout:25];rel[type=route][route~"^(${METRO_ROUTES.join("|")})$"](${s},${w},${n},${e})->.r;.r out body;(way(r.r);node(r.r););out skel geom;`;

interface Known {
    lines: { id: string; name: string; ways: number[]; stops: Position[] }[];
    ways: Map<number, Position[]>;
}

/** "Line 4", or the name alone where lines have one. */
export const metroName = (ref: string) => {
    const [own] = ref.split(" (");
    return own.length <= 2 || /^[A-Z]{0,3}\d+[A-Za-z]?$/.test(own)
        ? `Line ${ref}`
        : ref;
};

/** The directions of the map server's answer, put together to lines. */
export const parseMetro = (elements: any[]): Known => {
    const ways = new Map<number, Position[]>();
    const nodes = new Map<number, Position>();
    for (const x of elements) {
        if (x.type === "way") {
            const track = ((x.geometry ?? []) as any[])
                .filter(Boolean)
                .map((p): Position => [p.lon, p.lat]);
            if (track.length > 1) ways.set(x.id, track);
        } else if (x.type === "node") nodes.set(x.id, [x.lon, x.lat]);
    }
    const routes = elements.filter(
        (x) =>
            x.type === "relation" &&
            METRO_ROUTES.includes(x.tags?.route) &&
            !NOT_RUNNING.test(x.tags.state ?? "") &&
            refOf(x.tags),
    );
    const isTrack = (m: any) =>
        m.type === "way" && !/platform|station/.test(m.role ?? "");
    // Lines of two cities may have the same number
    const named = tellApart(
        routes.flatMap((route) => [
            route,
            ...(route.members as any[])
                .flatMap((m) =>
                    m.type === "node"
                        ? [nodes.get(m.ref)]
                        : isTrack(m)
                          ? (ways.get(m.ref) ?? [])
                          : [],
                )
                .filter((p) => p !== undefined)
                .map(([lon, lat]) => ({ type: "node", lat, lon })),
        ]),
    ).filter((x) => x.type === "relation");

    const lines = new Map<string, Known["lines"][number]>();
    for (const { tags, members } of named) {
        const ref = refOf(tags);
        const id = `${tags.route} ${ref}`;
        const line = lines.get(id) ?? {
            id,
            name: metroName(ref),
            ways: [],
            stops: [],
        };
        lines.set(id, line);
        for (const m of members as any[]) {
            const stop = m.type === "node" && nodes.get(m.ref);
            if (stop) line.stops.push(stop);
            else if (isTrack(m)) line.ways.push(m.ref);
        }
    }
    return {
        lines: _.sortBy([...lines.values()], "id").map((x) => ({
            ...x,
            ways: _.uniq(x.ways),
        })),
        ways,
    };
};

const parsed = new WeakMap<object, Known>();
const answers = createMemo<any>(4);

const loadIn = async (box: Box, options: RequestOptions) => {
    const query = metroQuery(box);
    const data = await answers(query, () =>
        getOverpassData(
            query,
            "Loading metro lines...",
            CacheType.CACHE,
            options,
        ),
    );
    throwIfAborted(options.signal);
    let known = parsed.get(data);
    if (!known) parsed.set(data, (known = parseMetro(data.elements)));
    return known;
};

/** Downloads the lines of the game area, so that the question needs no network. */
export const prepareMetro = async (area: any, options: RequestOptions) => {
    const box = turf.bbox(area);
    if (isWide(box)) return;
    await getOverpassData(
        metroQuery(boxAround(box, 0.01)),
        undefined,
        CacheType.CACHE,
        { ...options, priority: "low" },
    );
};

const gameArea = (): MapArea => {
    const area = (mapGeoJSON.get() ?? polyGeoJSON.get()) as MapArea | null;
    if (!area?.features.length) {
        throw new Error("The game area is still loading.");
    }
    return area;
};

/* What is inside the game area */

const CELL = 0.01;
const insides = new WeakMap<object, (p: Position) => boolean>();

/** Borders can have thousands of corners, so only points near them ask all. */
export const insideOf = (area: MapArea) => {
    let inside = insides.get(area);
    if (inside) return inside;
    const polygons = area.features.flatMap((x) => polygonsOf(x));
    const exact = (p: Position) =>
        polygons.some(
            ([shell, ...holes]) =>
                isInside(p, shell) && !holes.some((x) => isInside(p, x)),
        );
    const cellOf = ([x, y]: Position) =>
        `${Math.floor(x / CELL)} ${Math.floor(y / CELL)}`;
    const border = new Set<string>();
    for (const ring of polygons.flat()) {
        for (let i = 1; i < ring.length; i++) {
            const [[ax, ay], [bx, by]] = [ring[i - 1], ring[i]];
            const [w, e] = [Math.min(ax, bx), Math.max(ax, bx)];
            const steps = Math.floor(e / CELL) - Math.floor(w / CELL);
            // Column by column, all cells the piece passes
            for (let c = 0; c <= steps; c++) {
                const column = Math.floor(w / CELL) + c;
                const at = (x: number) =>
                    ax === bx
                        ? ay
                        : ay +
                          ((_.clamp(x, w, e) - ax) / (bx - ax)) * (by - ay);
                const ends =
                    ax === bx
                        ? [ay, by]
                        : [at(column * CELL), at((column + 1) * CELL)];
                const low = Math.floor(Math.min(...ends) / CELL - 1e-6);
                const high = Math.floor(Math.max(...ends) / CELL + 1e-6);
                for (let r = low; r <= high; r++) border.add(`${column} ${r}`);
            }
        }
    }
    const whole = new Map<string, boolean>();
    inside = (p) => {
        const cell = cellOf(p);
        if (border.has(cell)) return exact(p);
        let known = whole.get(cell);
        if (known === undefined) whole.set(cell, (known = exact(p)));
        return known;
    };
    insides.set(area, inside);
    return inside;
};

/* Geometry on a flat map around the seekers */

const apart = (a: Position, b: Position) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]);

const nearestOn = (p: Position, { a, b }: Pick<Piece, "a" | "b">): Position => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const size = dx * dx + dy * dy;
    const t = size
        ? _.clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / size, 0, 1)
        : 0;
    return [a[0] + t * dx, a[1] + t * dy];
};

/** Things on the flat map by square, to look around a place. */
class Squares<T> {
    private squares = new Map<number, T[]>();
    private bounds = [Infinity, Infinity, -Infinity, -Infinity];
    constructor(private size: number) {}

    private key(i: number, j: number) {
        return i * 1_000_003 + j;
    }
    add([x, y]: Position, item: T) {
        const [i, j] = [Math.floor(x / this.size), Math.floor(y / this.size)];
        const [w, s, e, n] = this.bounds;
        this.bounds = [
            Math.min(w, i),
            Math.min(s, j),
            Math.max(e, i),
            Math.max(n, j),
        ];
        const list = this.squares.get(this.key(i, j));
        if (list) list.push(item);
        else this.squares.set(this.key(i, j), [item]);
    }
    /**
     * Square rings around a place, outwards. All that comes later is at least
     * `beyond` metres away.
     */
    *around([x, y]: Position): Generator<{ items: T[]; beyond: number }> {
        const [i, j] = [Math.floor(x / this.size), Math.floor(y / this.size)];
        const [w, s, e, n] = this.bounds;
        const last = Math.max(i - w, e - i, j - s, n - j);
        for (let k = 0; k <= last; k++) {
            const items: T[] = [];
            for (let c = Math.max(-k, w - i); c <= Math.min(k, e - i); c++) {
                const step = Math.abs(c) === k ? 1 : 2 * k;
                for (let r = -k; r <= k; r += step || 1) {
                    const list = this.squares.get(this.key(i + c, j + r));
                    if (list) for (const item of list) items.push(item);
                }
            }
            yield { items, beyond: k * this.size };
        }
    }
}

const nets = new WeakMap<object, ReturnType<typeof createMemo<MetroNet>>>();

/** The metro lines around the seekers. Rejects when they cannot be loaded. */
export const metroAround = async (
    { lat, lng, radius, unit }: MetroQuestion,
    options: RequestOptions = {},
): Promise<MetroNet> => {
    const area = gameArea();
    const reach = turf.convertLength(radius, unit, "meters");
    let memo = nets.get(area);
    if (!memo) nets.set(area, (memo = createMemo<MetroNet>(20)));
    return memo(JSON.stringify([lat, lng, reach]), async () => {
        const all = turf.bbox(area);
        const box = isWide(all)
            ? boxAround(
                  turf.bbox(
                      turf.circle([lng, lat], (reach * 1.05) / 1000, {
                          steps: 16,
                      }),
                  ),
                  0.25,
              )
            : boxAround(all, 0.01);
        const known = await loadIn(box, options);
        return buildNet(known, { lat, lng }, reach, insideOf(area));
    });
};

const buildNet = (
    known: Known,
    { lat, lng }: { lat: number; lng: number },
    reach: number,
    inside: (p: Position) => boolean,
): MetroNet => {
    const plane = planeAround(lng, lat);
    const pin: Position = [0, 0];
    const onWay = new Map<number, number[]>();
    known.lines.forEach((line, i) =>
        line.ways.forEach((way) =>
            onWay.set(way, [...(onWay.get(way) ?? []), i]),
        ),
    );

    const pieces: Piece[] = [];
    for (const [way, lines] of onWay) {
        const track = known.ways.get(way);
        if (!track) continue;
        const flat = track.map(plane.toPlane);
        // No hider within reach is nearer to track this far away
        if (flat.every((p) => apart(p, pin) > 4 * reach)) continue;
        for (let i = 1; i < flat.length; i++) {
            const [from, to] = [flat[i - 1], flat[i]];
            const steps = Math.max(1, Math.ceil(apart(from, to) / PIECE));
            const at = (t: number): Position => [
                from[0] + ((to[0] - from[0]) * t) / steps,
                from[1] + ((to[1] - from[1]) * t) / steps,
            ];
            for (let k = 0; k < steps; k++) {
                const mid = at(k + 0.5);
                if (!inside(plane.fromPlane(mid))) continue;
                pieces.push({ a: at(k), b: at(k + 1), mid, lines });
            }
        }
    }

    const found = known.lines.map((line, i) => {
        const own = pieces.filter((x) => x.lines.includes(i));
        const stops = line.stops
            .filter(inside)
            .map(plane.toPlane)
            .filter((x) => apart(x, pin) <= reach);
        const complete =
            line.ways.length > 0 &&
            line.ways.every((x) => known.ways.has(x)) &&
            stops.every((stop) =>
                own.some((x) => apart(stop, x.mid) <= GAP + PIECE),
            );
        const nearest = _.minBy(
            [...own.map((x) => nearestOn(pin, x)), ...stops],
            (p) => apart(pin, p),
        );
        return (
            nearest && {
                index: i,
                line: {
                    id: line.id,
                    name: line.name,
                    distance: apart(pin, nearest),
                    point: plane
                        .fromPlane(nearest)
                        .map((x) => Number(x.toFixed(6))),
                    complete,
                },
            }
        );
    });
    const near = _.sortBy(_.compact(found), [
        (x) => x.line.distance,
        (x) => x.line.id,
    ]);
    const offered = near.filter((x) => x.line.distance <= reach);
    const place = new Map(offered.map((x, i) => [x.index, i]));

    const ours = pieces.flatMap((x) => {
        const lines = x.lines.flatMap((i) => place.get(i) ?? []);
        return lines.length ? [{ ...x, lines }] : [];
    });
    // Tracks side by side, such as one for each direction, count as one
    const squares = new Squares<Piece>(2 * SHARED);
    ours.forEach((x) => squares.add(x.mid, x));
    const shared = ours.map((x) => {
        const lines = new Set(x.lines);
        for (const { items, beyond } of squares.around(x.mid)) {
            for (const other of items) {
                if (apart(other.mid, x.mid) <= SHARED) {
                    other.lines.forEach((i) => lines.add(i));
                }
            }
            if (beyond >= SHARED) break;
        }
        return [...lines].sort((a, b) => a - b);
    });
    return {
        lines: offered.map((x) => x.line),
        near: near.map((x) => x.line),
        pieces: ours.map((x, i) => ({ ...x, lines: shared[i] })),
        plane,
        reach,
    };
};

/** The lines within reach whose track the map does not have in full. */
export const incompleteIn = (net: MetroNet) =>
    net.lines.filter((x) => !x.complete).map((x) => x.name);

/**
 * The lines nearest to a place, more than one where they share their track,
 * and how far the next other line is. Null without any track.
 */
export const nearestLines = (
    net: MetroNet,
    { lat, lng }: { lat: number; lng: number },
) => {
    const at = net.plane.toPlane([lng, lat]);
    const away = net.pieces.map((x) => apart(at, nearestOn(at, x)));
    let best = 0;
    away.forEach((x, i) => {
        if (x < away[best]) best = i;
    });
    if (!net.pieces.length) return null;
    const { lines } = net.pieces[best];
    let next = Infinity;
    net.pieces.forEach((x, i) => {
        if (away[i] < next && x.lines.some((l) => !lines.includes(l))) {
            next = away[i];
        }
    });
    return {
        lines: lines.map((i) => net.lines[i]),
        metres: away[best],
        nextMetres: next,
    };
};

/** Points along the track, dense only where another line decides nearby. */
const samplesOf = ({ pieces }: MetroNet) => {
    const setOf = (x: Piece) => x.lines.join();
    const squares = new Squares<Piece>(250);
    pieces.forEach((x) => squares.add(x.mid, x));
    const kept: Piece[] = [];
    const keptAt = new Squares<Piece>(WIDEST / 2);
    /** With s metres between samples the border is off by s²/4D or less. */
    const spacing = (piece: Piece) => {
        const own = setOf(piece);
        let other = LOOK_AROUND;
        for (const { items, beyond } of squares.around(piece.mid)) {
            for (const x of items) {
                const distance = apart(x.mid, piece.mid);
                if (distance < other && setOf(x) !== own) other = distance;
            }
            if (beyond >= other) break;
        }
        return _.clamp(Math.sqrt(40 * other), PIECE, WIDEST);
    };
    let last: Piece | undefined;
    let wanted = 0;
    for (const piece of pieces) {
        const goesOn =
            last &&
            setOf(last) === setOf(piece) &&
            apart(last.mid, piece.mid) < wanted;
        if (goesOn) continue;
        last = piece;
        wanted = spacing(piece);
        let covered = false;
        for (const { items, beyond } of keptAt.around(piece.mid)) {
            covered ||= items.some(
                (x) =>
                    setOf(x) === setOf(piece) &&
                    apart(x.mid, piece.mid) < wanted / 2,
            );
            if (covered || beyond >= wanted / 2) break;
        }
        if (covered) continue;
        kept.push(piece);
        keptAt.add(piece.mid, piece);
    }
    return kept;
};

/** What of a polygon is nearer to `site` than to `other`. */
const nearerPart = (polygon: Position[], site: Position, other: Position) => {
    const [dx, dy] = [other[0] - site[0], other[1] - site[1]];
    const limit =
        (other[0] ** 2 + other[1] ** 2 - site[0] ** 2 - site[1] ** 2) / 2;
    const side = ([x, y]: Position) => limit - x * dx - y * dy;
    const out: Position[] = [];
    polygon.forEach((start, i) => {
        const end = polygon[(i + 1) % polygon.length];
        const [from, to] = [side(start), side(end)];
        if (from >= 0) out.push(start);
        if (from >= 0 !== to >= 0) {
            const t = from / (from - to);
            out.push([
                start[0] + (end[0] - start[0]) * t,
                start[1] + (end[1] - start[1]) * t,
            ]);
        }
    });
    return out;
};

/** Straight on the flat map is slightly bent on the globe. */
const BEND_STEP = 2000;

const toGlobe = (ring: Position[], plane: MetroNet["plane"]) => {
    const out = ring.slice(1).flatMap((to, i) => {
        const from = ring[i];
        const steps = Math.max(1, Math.ceil(apart(from, to) / BEND_STEP));
        return _.range(steps).map((k) =>
            plane.fromPlane([
                from[0] + ((to[0] - from[0]) * k) / steps,
                from[1] + ((to[1] - from[1]) * k) / steps,
            ]),
        );
    });
    return [...out, out[0]];
};

const nearestAreas = new WeakMap<
    MetroNet,
    Map<string, Feature<MultiPolygon> | null>
>();

/**
 * Where each line is the nearest one, by line id; shared track counts for all
 * of its lines, so areas can overlap. Reaches a bit beyond the circle.
 */
export const metroCells = (net: MetroNet) => {
    let result = nearestAreas.get(net);
    if (result) return result;
    const samples = samplesOf(net);
    const squares = new Squares<Piece>(Math.max(100, net.reach / 25));
    samples.forEach((x) => squares.add(x.mid, x));
    const r = net.reach * 1.02;
    const cells = samples.map(({ mid }) => {
        let cell: Position[] = [
            [-r, -r],
            [r, -r],
            [r, r],
            [-r, r],
        ];
        for (const { items, beyond } of squares.around(mid)) {
            for (const other of items) {
                if (apart(other.mid, mid) < 1e-6) continue;
                cell = nearerPart(cell, mid, other.mid);
                if (cell.length < 3) return null;
            }
            if (beyond > 2 * Math.max(...cell.map((p) => apart(p, mid)))) break;
        }
        return cell;
    });
    result = new Map(
        net.lines.map(({ id }, i) => {
            const own = cells.filter(
                (cell, k) => cell && samples[k].lines.includes(i),
            ) as Position[][];
            const polygons = own.length ? flatUnion(own) : [];
            return [
                id,
                polygons.length
                    ? turf.multiPolygon(
                          polygons.map((rings) =>
                              rings.map((x) => toGlobe(x, net.plane)),
                          ),
                      )
                    : null,
            ];
        }),
    );
    nearestAreas.set(net, result);
    return result;
};
