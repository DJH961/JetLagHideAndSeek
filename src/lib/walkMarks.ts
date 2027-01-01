/**
 * The search trail as it is drawn, in pixels of the screen: smooth lines,
 * which are parted lengthwise into two or three where one walked twice or
 * three times, a thin bar where such a part begins and ends, and its number.
 */
import { cellKey, toSegment, type Trail } from "@/lib/walkTrail";

type Point = { x: number; y: number };

export interface Sizes {
    /** The coloured line. */
    core: number;
    /** The fine lines which part it lengthwise; 0 for no marks. */
    lane: number;
    /** The number. */
    chip: { width: number; height: number };
}

/** Smoothly thicker from the whole zone to a single street. */
export const sizesAt = (zoom: number): Sizes => {
    const near = Math.min(1, Math.max(0, (zoom - 15) / 3));
    return {
        core: 3.8 + near * 3.2,
        lane: zoom < 14.75 ? 0 : 0.8 + near * 0.6,
        chip: { width: 14 + near * 3, height: 10 + near * 2 },
    };
};

/** A smooth line; `old` is the way along the trail's own points. */
export interface Curve {
    points: Point[];
    /** Pixels from the start, along this line. */
    along: number[];
    length: number;
    /** The place along this line of the trail's point `i`. */
    placeOf: (i: number) => number;
}

/** Less than this from a straight line cannot be seen. */
const PLAIN_PX = 0.7;

const simple = (points: Point[], least: number) => {
    const keep = new Set([0, points.length - 1]);
    const open: [number, number][] = [[0, points.length - 1]];
    while (open.length) {
        const [from, to] = open.pop()!;
        let most = least;
        let at = -1;
        for (let i = from + 1; i < to; i++) {
            const { x, y } = points[i];
            const away = toSegment(x, y, points[from], points[to]);
            if (away > most) [most, at] = [away, i];
        }
        if (at < 0) continue;
        keep.add(at);
        open.push([from, at], [at, to]);
    }
    return [...keep].sort((a, b) => a - b);
};

/** Without tiny bends, and with round corners. */
export const curveOf = (raw: Point[], radius: number): Curve => {
    const own = [0];
    for (let i = 1; i < raw.length; i++) {
        own.push(
            own[i - 1] +
                Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y),
        );
    }
    const kept = simple(raw, PLAIN_PX);
    const points: Point[] = [];
    /** The way along `raw` at every point. */
    const old: number[] = [];
    const add = (x: number, y: number, at: number) => {
        points.push({ x, y });
        old.push(at);
    };
    kept.forEach((id, i) => {
        const p = raw[id];
        const [a, b] = [raw[kept[i - 1]], raw[kept[i + 1]]];
        const into = a ? Math.hypot(p.x - a.x, p.y - a.y) : 0;
        const out = b ? Math.hypot(b.x - p.x, b.y - p.y) : 0;
        if (!into || !out) return add(p.x, p.y, own[id]);
        const [ax, ay] = [(a.x - p.x) / into, (a.y - p.y) / into];
        const [bx, by] = [(b.x - p.x) / out, (b.y - p.y) / out];
        const half =
            Math.acos(Math.max(-1, Math.min(1, -ax * bx - ay * by))) / 2;
        const room = Math.min(
            radius * Math.min(1.6, Math.tan(half)),
            into * 0.5,
            out * 0.5,
        );
        const from = own[id] - ((own[id] - own[kept[i - 1]]) * room) / into;
        const to = own[id] + ((own[kept[i + 1]] - own[id]) * room) / out;
        const count = Math.max(1, Math.ceil(half * 6));
        for (let k = 0; k <= count; k++) {
            const f = k / count;
            const [u, v] = [(1 - f) ** 2 * room, f ** 2 * room];
            add(
                p.x + ax * u + bx * v,
                p.y + ay * u + by * v,
                from + (to - from) * f,
            );
        }
    });
    const along = [0];
    for (let i = 1; i < points.length; i++) {
        along.push(
            along[i - 1] +
                Math.hypot(
                    points[i].x - points[i - 1].x,
                    points[i].y - points[i - 1].y,
                ),
        );
    }
    return {
        points,
        along,
        length: along[along.length - 1],
        placeOf: (i) => {
            const k = Math.max(1, firstFrom(old, own[i]));
            const part = old[k] - old[k - 1];
            const f = part ? (own[i] - old[k - 1]) / part : 1;
            return (
                along[k - 1] +
                (along[k] - along[k - 1]) * Math.min(1, Math.max(0, f))
            );
        },
    };
};

/** The first place in a rising list which is not below `want`. */
const firstFrom = (list: number[], want: number) => {
    let low = 0;
    let high = list.length - 1;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (list[middle] < want) low = middle + 1;
        else high = middle;
    }
    return low;
};

const pointAt = ({ points, along, length }: Curve, s: number): Point => {
    const want = Math.min(length, Math.max(0, s));
    const k = Math.max(1, firstFrom(along, want));
    if (k >= points.length) return points[0];
    const f = (want - along[k - 1]) / (along[k] - along[k - 1] || 1);
    const [a, b] = [points[k - 1], points[k]];
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
};

/** The direction around a place, evened out over `reach` to both sides. */
const angleAt = (curve: Curve, s: number, reach: number) => {
    const middle = Math.min(Math.max(s, reach), curve.length - reach);
    const a = pointAt(curve, middle - reach);
    const b = pointAt(curve, middle + reach);
    return Math.atan2(b.y - a.y, b.x - a.x);
};

export const partOf = (curve: Curve, from: number, to: number) => {
    const { points, along } = curve;
    const list = [pointAt(curve, from)];
    for (
        let i = firstFrom(along, from);
        i < points.length && along[i] < to;
        i++
    ) {
        if (along[i] > from) list.push(points[i]);
    }
    list.push(pointAt(curve, to));
    return list;
};

export const curvesOf = (
    { strokes }: Trail,
    points: Point[],
    { core }: Sizes,
) =>
    strokes.map(({ nodes }) =>
        curveOf(
            nodes.map((id) => points[id]),
            core * 1.5,
        ),
    );

export interface Marks {
    /** Along parts walked more than once: one fine line for twice, else two. */
    lanes: Point[][];
    /** Across the line, where such a part begins and ends. */
    bars: [Point, Point][];
    chips: (Point & { times: number })[];
}

/** The same line, so many pixels to the side. */
const beside = (line: Point[], away: number) =>
    line.map(({ x, y }, i) => {
        const a = line[Math.max(0, i - 1)];
        const b = line[Math.min(line.length - 1, i + 1)];
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        return {
            x: x - ((b.y - a.y) / length) * away,
            y: y + ((b.x - a.x) / length) * away,
        };
    });

const LOOK_PX = 1.5;
const DOT_PX = 7;

export const marksOf = (
    { edges, at, strokes }: Trail,
    curves: Curve[],
    { core, lane, chip }: Sizes,
    /** What no number may lie on, such as the dot of the station. */
    dots: Point[] = [],
): Marks => {
    const marks: Marks = { lanes: [], bars: [], chips: [] };
    if (!lane) return marks;
    /** From the middle of another line, so that a junction is plain. */
    const clear = core * 0.9 + 1.2;
    const size = chip.width / 2 + core + 4;
    const cellOf = (x: number) => Math.floor(x / size);
    const grid = new Map<number, [stroke: number, piece: number][]>();
    curves.forEach(({ points }, stroke) => {
        for (let i = 1; i < points.length; i++) {
            const [a, b] = [points[i - 1], points[i]];
            for (
                let x = cellOf(Math.min(a.x, b.x));
                x <= cellOf(Math.max(a.x, b.x));
                x++
            ) {
                for (
                    let y = cellOf(Math.min(a.y, b.y));
                    y <= cellOf(Math.max(a.y, b.y));
                    y++
                ) {
                    const key = cellKey(x, y);
                    const list = grid.get(key);
                    if (list) list.push([stroke, i]);
                    else grid.set(key, [[stroke, i]]);
                }
            }
        }
    });
    /** How near the nearest other line is, or this one coming back. */
    const nearest = (own: number, s: number, { x, y }: Point) => {
        let least = Infinity;
        for (let i = cellOf(x) - 1; i <= cellOf(x) + 1; i++) {
            for (let j = cellOf(y) - 1; j <= cellOf(y) + 1; j++) {
                for (const [stroke, k] of grid.get(cellKey(i, j)) ?? []) {
                    const { points, along } = curves[stroke];
                    if (
                        stroke === own &&
                        along[k - 1] - s < clear * 4 &&
                        s - along[k] < clear * 4
                    ) {
                        continue;
                    }
                    least = Math.min(
                        least,
                        toSegment(x, y, points[k - 1], points[k]),
                    );
                }
            }
        }
        return least;
    };

    const runs = strokes.flatMap((stroke, id) => {
        const curve = curves[id];
        const list: {
            id: number;
            curve: Curve;
            from: number;
            to: number;
            times: number;
            first: number;
            last: number;
        }[] = [];
        stroke.edges.forEach((edge, i) => {
            const { times } = edges[edge];
            const run = list[list.length - 1];
            const to = curve.placeOf(i + 1);
            if (run?.times === times) {
                run.to = to;
                run.last = i + 1;
            } else {
                list.push({
                    id,
                    curve,
                    from: curve.placeOf(i),
                    to,
                    times,
                    first: i,
                    last: i + 1,
                });
            }
        });
        return list.filter(
            (run) => run.times > 1 && run.to - run.from > core * 1.5,
        );
    });
    runs.sort((a, b) => b.to - b.from - (a.to - a.from));

    const barred = new Set<number>();
    for (const { id, curve, from, to, times, first, last } of runs) {
        const count = Math.ceil((to - from) / LOOK_PX);
        const step = (to - from) / count;
        const free: boolean[] = [];
        for (let i = 0; i <= count; i++) {
            const s = from + i * step;
            free.push(nearest(id, s, pointAt(curve, s)) >= clear);
        }
        // The bars, beside a junction and not in it
        const ends = [from, to];
        [0, 1].forEach((end) => {
            const node = strokes[id].nodes[end ? last : first];
            let k = end ? count : 0;
            while (k >= 0 && k <= count && !free[k]) k += end ? -1 : 1;
            if (k < 0 || k > count) return;
            const s = (ends[end] = from + k * step);
            if (at[node].length === 2 && barred.has(node)) return;
            barred.add(node);
            const angle = angleAt(curve, s, core / 2) + Math.PI / 2;
            const { x, y } = pointAt(curve, s);
            const [dx, dy] = [Math.cos(angle), Math.sin(angle)].map(
                (q) => q * (core / 2 + 1),
            );
            marks.bars.push([
                { x: x - dx, y: y - dy },
                { x: x + dx, y: y + dy },
            ]);
        });

        // The number: near the middle, clear of other lines and numbers
        const middle = (from + to) / 2;
        const spots = free
            .map((is, i) => ({ is, s: from + i * step }))
            .filter(
                ({ is, s }) =>
                    is &&
                    Math.min(s - ends[0], ends[1] - s) > chip.height * 0.6,
            )
            .sort((a, b) => Math.abs(a.s - middle) - Math.abs(b.s - middle));
        const fits = (s: number, room: number, overDot: boolean) => {
            const p = pointAt(curve, s);
            const hits = (list: Point[], dx: number, dy: number) =>
                list.some(
                    (q) => Math.abs(q.x - p.x) < dx && Math.abs(q.y - p.y) < dy,
                );
            return (
                !hits(marks.chips, chip.width + 6, chip.height + 6) &&
                (overDot ||
                    !hits(
                        dots,
                        chip.width / 2 + DOT_PX,
                        chip.height / 2 + DOT_PX,
                    )) &&
                nearest(id, s, p) >= room
            );
        };
        const [wide, tight] = [chip.width, chip.height].map(
            (x) => x / 2 + core / 2 + 1,
        );
        const spot =
            spots.find(({ s }) => fits(s, wide, false)) ??
            spots.find(({ s }) => fits(s, tight, false)) ??
            spots.find(({ s }) => fits(s, tight, true));
        if (spot) {
            marks.chips.push({ ...pointAt(curve, spot.s), times });
        }

        let start = -1;
        free.forEach((is, i) => {
            if (is && start < 0) start = i;
            if (start < 0 || (is && i < count)) return;
            const a = Math.max(from + start * step, ends[0] + 0.7);
            const b = Math.min(from + (is ? i : i - 1) * step, ends[1] - 0.7);
            start = -1;
            if (b - a < 2) return;
            const line = partOf(curve, a, b);
            if (times === 2) marks.lanes.push(line);
            // Three parts as wide as each other; more only says the number
            else {
                const away = (core + lane) / 6;
                marks.lanes.push(beside(line, away), beside(line, -away));
            }
        });
    }
    return marks;
};
