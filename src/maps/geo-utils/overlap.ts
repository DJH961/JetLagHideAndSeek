/**
 * What two areas with thousands of corners share. The general way of turf goes
 * through all lines of both, which blocks a phone for seconds. But most rings
 * of these areas, such as shrunk zones, do not touch any ring of the other
 * one: they are kept or left out whole, and only the few which do touch are
 * worked out together.
 */
import * as differenceOperator from "@arcgis/core/geometry/operators/differenceOperator.js";
import * as intersectionOperator from "@arcgis/core/geometry/operators/intersectionOperator.js";
import * as simplifyOperator from "@arcgis/core/geometry/operators/simplifyOperator.js";
import * as unionOperator from "@arcgis/core/geometry/operators/unionOperator.js";
import ArcPolygon from "@arcgis/core/geometry/Polygon.js";
import * as turf from "@turf/turf";
import _ from "lodash";

import {
    covers,
    crosses,
    cutHoleSteps,
    liesIn,
    polygonsOf,
    type Shape,
    touches,
} from "./rings";
import { type Box, boxOf, type Ring, signedArea } from "./shrink";
import { atOnce, type Steps } from "./steps";

/** Below this many corners turf is just as fast. */
const MANY_CORNERS = 500;
/** In degrees, about 500 m. */
const CELL = 0.005;
/** Lines this near to each other count as touching: about 1 cm. */
const CLOSE = 1e-7;

interface Line {
    ring: Ring;
    box: Box;
    /** Rings of the other area which this one crosses or touches. */
    met: Set<Line>;
    /** The same ring in the other area. */
    twin?: Line;
}
interface Part {
    shell: Line;
    holes: Line[];
}

const toLine = (ring: Ring): Line => ({
    ring,
    box: boxOf([ring]),
    met: new Set(),
});
const partsOf = (area: Shape): Part[] =>
    polygonsOf(area).map(([shell, ...holes]) => ({
        shell: toLine(shell),
        holes: holes.map(toLine),
    }));
const linesOf = (parts: Part[]) =>
    parts.flatMap(({ shell, holes }) => [shell, ...holes]);

const isSame = (a: Line, b: Line) => {
    if (
        a.ring.length !== b.ring.length ||
        a.box.some((x, i) => Math.abs(x - b.box[i]) > CLOSE)
    ) {
        return false;
    }
    // One may start elsewhere or run the other way
    const { length } = a.ring;
    const corners = length - 1;
    const near = (p: number[], q: number[]) =>
        Math.abs(p[0] - q[0]) < CLOSE && Math.abs(p[1] - q[1]) < CLOSE;
    return b.ring.some(
        (at, start) =>
            near(a.ring[0], at) &&
            [1, corners - 1].some((step) =>
                a.ring.every(
                    (p, i) =>
                        i === corners ||
                        near(p, b.ring[(start + i * step) % corners]),
                ),
            ),
    );
};

const awayFrom = (p: number[], a: number[], b: number[]) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const x = p[0] - a[0];
    const y = p[1] - a[1];
    const t = Math.max(
        0,
        Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)),
    );
    return Math.hypot(x - t * dx, y - t * dy);
};
const meet = (a: number[], b: number[], c: number[], d: number[]) =>
    Math.max(a[0], b[0]) + CLOSE >= Math.min(c[0], d[0]) &&
    Math.max(c[0], d[0]) + CLOSE >= Math.min(a[0], b[0]) &&
    Math.max(a[1], b[1]) + CLOSE >= Math.min(c[1], d[1]) &&
    Math.max(c[1], d[1]) + CLOSE >= Math.min(a[1], b[1]) &&
    (crosses(a, b, c, d) ||
        awayFrom(a, c, d) < CLOSE ||
        awayFrom(b, c, d) < CLOSE ||
        awayFrom(c, a, b) < CLOSE ||
        awayFrom(d, a, b) < CLOSE);

/** Notes which rings of one list meet which of the other. */
function* findMeetings(first: Line[], second: Line[]): Steps<void> {
    const [w1, s1, e1, n1] = boxOf(first.map((x) => x.ring));
    const [w2, s2, e2, n2] = boxOf(second.map((x) => x.ring));
    const both: Box = [
        Math.max(w1, w2) - CELL,
        Math.max(s1, s2) - CELL,
        Math.min(e1, e2) + CELL,
        Math.min(n1, n2) + CELL,
    ];
    const columns = Math.ceil((both[2] - both[0]) / CELL) + 1;
    const rows = Math.ceil((both[3] - both[1]) / CELL) + 1;
    if (columns < 1 || rows < 1) return;

    const cells = (
        a: number[],
        b: number[],
        use: (cell: number) => void,
    ): void => {
        const l = Math.floor((Math.min(a[0], b[0]) - CLOSE - both[0]) / CELL);
        const r = Math.floor((Math.max(a[0], b[0]) + CLOSE - both[0]) / CELL);
        const d = Math.floor((Math.min(a[1], b[1]) - CLOSE - both[1]) / CELL);
        const u = Math.floor((Math.max(a[1], b[1]) + CLOSE - both[1]) / CELL);
        if (r < 0 || u < 0 || l >= columns || d >= rows) return;
        if ((r - l + 1) * (u - d + 1) > 16) {
            // Long lines in two halves, or they would touch too many cells
            const middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            cells(a, middle, use);
            cells(middle, b, use);
            return;
        }
        for (let y = Math.max(0, d); y <= Math.min(rows - 1, u); y++) {
            for (let x = Math.max(0, l); x <= Math.min(columns - 1, r); x++) {
                use(y * columns + x);
            }
        }
    };
    const grid = new Map<number, { line: Line; i: number }[]>();
    for (const line of first) {
        if (line.twin || !touches(line.box, both)) continue;
        yield;
        for (let i = 1; i < line.ring.length; i++) {
            cells(line.ring[i - 1], line.ring[i], (cell) => {
                const at = grid.get(cell);
                if (at) at.push({ line, i });
                else grid.set(cell, [{ line, i }]);
            });
        }
    }
    for (const line of second) {
        if (line.twin || !touches(line.box, both)) continue;
        yield;
        for (let i = 1; i < line.ring.length; i++) {
            const c = line.ring[i - 1];
            const d = line.ring[i];
            cells(c, d, (cell) => {
                for (const other of grid.get(cell) ?? []) {
                    if (line.met.has(other.line)) continue;
                    const { ring } = other.line;
                    if (meet(ring[other.i - 1], ring[other.i], c, d)) {
                        line.met.add(other.line);
                        other.line.met.add(line);
                    }
                }
            });
        }
    }
}

/** Only for rings of different areas. */
const relation = (a: Line, b: Line) => {
    if (a.twin === b) return "same";
    if (a.met.has(b)) return "meet";
    if (covers(b.box, a.box) && liesIn(a.ring, b.ring)) return "in";
    if (covers(a.box, b.box) && liesIn(b.ring, a.ring)) return "around";
    return "apart";
};

/* The few which touch: with ArcGIS, several times as fast as turf */

/** Degrees enlarged, so that a rounding error of a millimetre stays one. */
const SCALE = 1e5;
const prepared = new WeakMap<Ring, ArcPolygon>();
const toArc = (ring: Ring) => {
    let shape = prepared.get(ring);
    if (!shape) {
        shape = simplifyOperator.execute(
            new ArcPolygon({
                rings: [ring.map(([x, y]) => [x * SCALE, y * SCALE])],
                spatialReference: { wkid: 32632 },
            }),
        ) as ArcPolygon;
        prepared.set(ring, shape);
    }
    return shape;
};
/** Outer rings and holes; outer ones run clockwise there. */
const fromArc = (shape: unknown) => {
    const rings = (shape as ArcPolygon | null)?.rings ?? [];
    const [outer, holes] = _.partition(rings, (x) => signedArea(x) < 0);
    const back = (list: Ring[]) =>
        list.map((ring) =>
            ring.map(([x, y]) => [x / SCALE, y / SCALE]).reverse(),
        );
    return { outer: back(outer), holes: back(holes) };
};
const merge = (rings: Ring[]) =>
    unionOperator.executeMany(rings.map(toArc)) as ArcPolygon;

/** What two polygons share, or null. */
function* overlapOfParts(a: Part, b: Part): Steps<Ring[][] | null> {
    let shells: Ring[];
    /** Whether the shared part has the outline of `a` or `b`, unchanged. */
    let whose: Part | undefined;
    const kind = relation(a.shell, b.shell);
    if (kind === "apart") return null;
    if (kind === "same" || kind === "in") {
        shells = [a.shell.ring];
        whose = a;
    } else if (kind === "around") {
        shells = [b.shell.ring];
        whose = b;
    } else {
        const [first, second] = [toArc(a.shell.ring), toArc(b.shell.ring)];
        yield;
        shells = fromArc(intersectionOperator.execute(first, second)).outer;
        yield;
        if (shells.length === 0) return null;
    }

    /** Holes which matter, and whether they reach over the outline. */
    const holes = new Map<Line, boolean>();
    for (const [own, other] of [
        [a, b],
        [b, a],
    ]) {
        for (const hole of own.holes) {
            if (whose === own || kind === "same") {
                if (shells[0] && touches(hole.box, other.shell.box)) {
                    holes.set(hole, false);
                }
                continue;
            }
            const place = relation(hole, other.shell);
            if (place === "same" || place === "around") return null;
            if (place !== "apart") holes.set(hole, place === "meet");
        }
    }
    // Of two holes in each other, or the same twice, one is enough
    const groups = new Map<Line, Line[]>();
    for (const hole of a.holes) {
        if (!holes.has(hole)) continue;
        for (const other of b.holes) {
            if (!holes.has(other) || !touches(hole.box, other.box)) continue;
            const place = relation(hole, other);
            if (place === "same" || place === "around") holes.delete(other);
            else if (place === "in") {
                holes.delete(hole);
                break;
            }
        }
    }
    for (const hole of holes.keys()) {
        if (groups.has(hole)) continue;
        const group: Line[] = [];
        const open = [hole];
        while (open.length) {
            const next = open.pop()!;
            if (groups.has(next)) continue;
            groups.set(next, group);
            group.push(next);
            for (const other of next.met)
                if (holes.has(other)) open.push(other);
        }
    }

    const cuts: Ring[] = [];
    /** Between holes which meet something can be left. */
    const gaps: Ring[] = [];
    const over: Ring[] = [];
    for (const group of new Set(groups.values())) {
        if (group.some((x) => holes.get(x))) {
            over.push(...group.map((x) => x.ring));
            continue;
        }
        if (group.length === 1) {
            cuts.push(group[0].ring);
            continue;
        }
        yield;
        const merged = fromArc(merge(group.map((x) => x.ring)));
        cuts.push(...merged.outer);
        gaps.push(...merged.holes);
    }
    // All at once, as each time goes through the whole outline
    if (over.length) {
        yield;
        const cut = merge(over);
        yield;
        const left: Ring[] = [];
        for (const ring of shells) {
            const outline = toArc(ring);
            yield;
            const rest = fromArc(differenceOperator.execute(outline, cut));
            left.push(...rest.outer);
            cuts.push(...rest.holes);
        }
        shells = left;
    }
    yield;
    return yield* cutHoleSteps([...shells, ...gaps], cuts);
}

/** Both areas have to be free of overlaps and lines which cross. */
export function* overlapSteps(a: Shape, b: Shape): Steps<Shape | null> {
    const first = partsOf(a);
    const second = partsOf(b);
    const all = [linesOf(first), linesOf(second)];
    if (_.sumBy(all.flat(), (x) => x.ring.length) < MANY_CORNERS) {
        return turf.intersect(turf.featureCollection([a, b]));
    }
    const bySize = _.groupBy(all[1], (x) => x.ring.length);
    for (const line of all[0]) {
        const twin = bySize[line.ring.length]?.find(
            (x) => !x.twin && isSame(line, x),
        );
        if (twin) [line.twin, twin.twin] = [twin, line];
    }
    yield;
    yield* findMeetings(all[0], all[1]);
    yield;
    const shared: Ring[][] = [];
    for (const one of first) {
        for (const other of second) {
            if (!touches(one.shell.box, other.shell.box)) continue;
            shared.push(...((yield* overlapOfParts(one, other)) ?? []));
        }
    }
    return shared.length ? turf.multiPolygon(shared) : null;
}

export const overlapOf = (a: Shape, b: Shape) => atOnce(overlapSteps(a, b));
