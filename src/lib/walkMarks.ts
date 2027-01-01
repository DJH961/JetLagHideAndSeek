/**
 * The faint stripes, the bars at both ends and the number on parts walked more
 * than once, in pixels of the screen. They keep clear of all other lines, corners and ends.
 */
import { cellKey, toSegment, type Trail } from "@/lib/walkTrail";

type Point = { x: number; y: number };

export interface Sizes {
    /** The coloured line. */
    core: number;
    /** From stripe to stripe; 0 for no stripes. */
    pitch: number;
    /** The number; 0 wide for none. */
    chip: { width: number; height: number };
}

/** Smoothly thicker from the whole zone to a single street. */
export const sizesAt = (zoom: number): Sizes => {
    const near = Math.min(1, Math.max(0, (zoom - 15) / 3));
    return {
        core: 4.6 + near * 4.4,
        pitch: zoom < 14.75 ? 0 : 7 + near * 3,
        chip:
            zoom < 14.75
                ? { width: 0, height: 0 }
                : { width: 17 + near * 5, height: 12 + near * 3 },
    };
};

export interface Marks {
    stripes: [x1: number, y1: number, x2: number, y2: number][];
    /** Across the line, where a part walked more than once begins and ends. */
    bars: Marks["stripes"];
    chips: (Point & { times: number })[];
}

/** A line with the way along it, for places so many pixels from its start. */
const measured = (points: Point[]) => {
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
    const length = along[along.length - 1];
    const placeAt = (s: number): Point => {
        const want = Math.min(length, Math.max(0, s));
        let low = 1;
        let high = points.length - 1;
        while (low < high) {
            const middle = (low + high) >> 1;
            if (along[middle] < want) low = middle + 1;
            else high = middle;
        }
        const part = along[low] - along[low - 1] || 1;
        const f = (want - along[low - 1]) / part;
        const [a, b] = [points[low - 1], points[low]];
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    };
    /** The direction around a place, evened out over `reach` to both sides. */
    const angleAt = (s: number, reach: number) => {
        const middle = Math.min(Math.max(s, reach), length - reach);
        const a = placeAt(middle - reach);
        const b = placeAt(middle + reach);
        return Math.atan2(b.y - a.y, b.x - a.x);
    };
    return { along, length, placeAt, angleAt };
};

const turn = (a: number, b: number) => {
    const d = Math.abs(a - b) % (2 * Math.PI);
    return d > Math.PI ? 2 * Math.PI - d : d;
};

/** From the direction of the line to that of a stripe. */
const SLANT = (52 * Math.PI) / 180;
/** Bent more than this within a stripe's reach is a corner and stays plain. */
const CORNER = (32 * Math.PI) / 180;
const LOOK_PX = 1.5;
const DOT_PX = 8;

export const marksOf = (
    { nodes, edges, at, stretches }: Trail,
    /** The nodes in pixels. */
    points: Point[],
    { core, pitch, chip }: Sizes,
    /** What no number may lie on, such as the dot of the station. */
    dots: Point[] = [],
): Marks => {
    const stripes: Marks["stripes"] = [];
    const bars: Marks["bars"] = [];
    const chips: Marks["chips"] = [];
    /** Two parts which meet share one bar. */
    const barred = new Set<number>();
    if (!pitch || nodes.length === 0) return { stripes, bars, chips };

    /** Free from the middle of another line, so that a junction is plain. */
    const clear = core / 2 + pitch * 0.85;
    const size = Math.max(clear, chip.width / 2 + core) + 4;
    const grid = new Map<number, number[]>();
    const cellOf = (v: number) => Math.floor(v / size);
    edges.forEach((edge, id) => {
        if (edge.times === 0) return;
        const [a, b] = [points[edge.a], points[edge.b]];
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
                if (list) list.push(id);
                else grid.set(key, [id]);
            }
        }
    });
    /** How near the nearest line is which `skip` does not leave out. */
    const nearest = (
        { x, y }: Point,
        skip: (id: number) => boolean,
        reach: number,
    ) => {
        let least = reach;
        for (let i = cellOf(x) - 1; i <= cellOf(x) + 1; i++) {
            for (let j = cellOf(y) - 1; j <= cellOf(y) + 1; j++) {
                for (const id of grid.get(cellKey(i, j)) ?? []) {
                    const { a, b } = edges[id];
                    const away = toSegment(x, y, points[a], points[b]);
                    if (away < least && !skip(id)) least = away;
                }
            }
        }
        return least;
    };

    const all = stretches
        .map((stretch) => {
            const line = measured(stretch.nodes.map((id) => points[id]));
            return { ...stretch, line };
        })
        .sort((a, b) => b.line.length - a.line.length);

    for (const { nodes: ids, edges: own, times, line } of all) {
        const { along, length, placeAt, angleAt } = line;
        const place = new Map(own.map((id, i) => [id, i]));
        // The same street going on beyond an end is no other line
        const beyond = new Set<number>();
        [ids[0], ids[ids.length - 1]].forEach((end, i) => {
            let node = end;
            let edge = i ? own[own.length - 1] : own[0];
            let sum = 0;
            while (at[node].length === 2 && sum < clear * 3) {
                const next = at[node][0] === edge ? at[node][1] : at[node][0];
                if (place.has(next) || beyond.has(next)) break;
                beyond.add(next);
                node = edges[next].a === node ? edges[next].b : edges[next].a;
                sum += Math.max(
                    0.1,
                    Math.hypot(
                        points[edges[next].a].x - points[edges[next].b].x,
                        points[edges[next].a].y - points[edges[next].b].y,
                    ),
                );
                edge = next;
            }
        });
        const others = (s: number) => (id: number) => {
            if (beyond.has(id)) return true;
            const i = place.get(id);
            // Its own line counts where it comes back beside itself
            return (
                i !== undefined &&
                along[i] - s < clear * 3 &&
                s - along[i + 1] < clear * 3
            );
        };

        const count = Math.max(1, Math.ceil(length / LOOK_PX));
        const free: boolean[] = [];
        for (let i = 0; i <= count; i++) {
            const s = (i / count) * length;
            const reach = Math.min(core, s, length - s);
            const bent =
                turn(
                    angleAt(s - core / 2, core / 2),
                    angleAt(s + core / 2, core / 2),
                ) > CORNER;
            free.push(
                !(reach > 0 && bent) &&
                    nearest(placeAt(s), others(s), clear) >= clear,
            );
        }
        const step = length / count;
        const gaps = () => {
            const list: [from: number, to: number][] = [];
            let from = -1;
            free.forEach((is, i) => {
                if (is && from < 0) from = i;
                if (from >= 0 && (!is || i === count)) {
                    list.push([from * step, (is ? i : i - 1) * step]);
                    from = -1;
                }
            });
            return list;
        };

        // The number: near the middle of the stretch, where there is room
        const reachOf = (s: number) => {
            const angle = angleAt(s, chip.width / 2);
            return Math.min(
                chip.width / 2 / Math.max(0.01, Math.abs(Math.cos(angle))),
                chip.height / 2 / Math.max(0.01, Math.abs(Math.sin(angle))),
            );
        };
        const spots = gaps()
            .flatMap(([from, to]) => {
                const list: { s: number; off: number }[] = [];
                // Plain ends, as with the stripes below
                const first = Math.max(from, pitch * 0.8);
                const last = Math.min(to, length - pitch * 0.8);
                for (let s = from; s <= to; s += 3) {
                    const reach = reachOf(s);
                    const sides = [s - first - reach, last - s - reach];
                    const less = Math.min(...sides);
                    // Stripes on one side at least, or it is too short
                    if (less < 0 || Math.max(...sides) < pitch * 2.5) continue;
                    const off = Math.abs(s - length / 2);
                    const lopsided = less < pitch * 2.5;
                    list.push({ s, off: lopsided ? off + length : off });
                }
                return list;
            })
            .sort((a, b) => a.off - b.off)
            .map(({ s }) => s);
        const fits = (s: number, room: number, overDot = false) => {
            const p = placeAt(s);
            const crowded = chips.some(
                (x) =>
                    Math.abs(x.x - p.x) < chip.width + 6 &&
                    Math.abs(x.y - p.y) < chip.height + 6,
            );
            const onDot = dots.some(
                (x) =>
                    Math.abs(x.x - p.x) < chip.width / 2 + DOT_PX &&
                    Math.abs(x.y - p.y) < chip.height / 2 + DOT_PX,
            );
            return (
                !crowded &&
                (overDot || !onDot) &&
                nearest(p, others(s), room) >= room
            );
        };
        // On a short stretch the number matters more than stripes beside it
        const short: number[] = [];
        for (let s = 0; s <= length; s += 3) {
            if (Math.min(s, length - s) >= Math.min(reachOf(s), length * 0.4)) {
                short.push(s);
            }
        }
        short.sort(
            (a, b) => Math.abs(a - length / 2) - Math.abs(b - length / 2),
        );
        const chipAt =
            spots.find((s) => fits(s, chip.width / 2 + core / 2)) ??
            (length >= chip.width
                ? [false, true]
                      .flatMap((overDot) => short.map((s) => ({ s, overDot })))
                      .find(({ s, overDot }) =>
                          fits(s, chip.height / 2 + core / 2, overDot),
                      )?.s
                : undefined);
        const clearEnds = [...free];
        if (chipAt !== undefined) {
            chips.push({ ...placeAt(chipAt), times });
            const reach = reachOf(chipAt) + pitch * 0.75;
            for (let i = 0; i <= count; i++) {
                if (Math.abs(i * step - chipAt) < reach) free[i] = false;
            }
        }

        // Bars across the line where the part begins and ends. At a junction
        // just beside it, so that it stays plain
        const reach = core / 2 + 1.1;
        [0, length].forEach((end, i) => {
            const node = ids[i ? ids.length - 1 : 0];
            const ahead = i ? -1 : 1;
            let s = end;
            if (at[node].length > 2) {
                const open = free.length - 1;
                let k = i ? open : 0;
                while (k >= 0 && k <= open && !clearEnds[k]) k += ahead;
                if (k < 0 || k > open) return;
                s = k * step - ahead * pitch * 0.35;
            } else if (barred.has(node)) return;
            if (length < pitch * 2) return;
            barred.add(node);
            const { x, y } = placeAt(s);
            const under = chips[chips.length - 1];
            if (
                chipAt !== undefined &&
                Math.abs(under.x - x) < chip.width / 2 + 1 &&
                Math.abs(under.y - y) < chip.height / 2 + 1
            ) {
                return;
            }
            const angle = angleAt(s, core / 2) + Math.PI / 2;
            const dx = Math.cos(angle) * reach;
            const dy = Math.sin(angle) * reach;
            bars.push([x - dx, y - dy, x + dx, y + dy]);
        });

        // The stripes count: pairs for twice, threes for three times
        const group = Math.min(times, 4);
        const tight = pitch * 0.5;
        const half = core / 2 - 0.5;
        const stripeAt = (s: number): Marks["stripes"][number] => {
            const { x, y } = placeAt(s);
            const angle = angleAt(s, core / 2) - SLANT;
            const long = half / Math.sin(SLANT);
            const dx = Math.cos(angle) * long;
            const dy = Math.sin(angle) * long;
            return [x - dx, y - dy, x + dx, y + dy];
        };
        let last: Marks["stripes"][number] | null = null;
        for (const [a, b] of gaps()) {
            // Clear of the bars at the ends
            const from = a > 0 ? a : pitch * 0.9;
            const to = b < length ? b : length - pitch * 0.9;
            const wide = (group - 1) * tight;
            if (to - from < wide) continue;
            const groups = Math.max(
                1,
                Math.round((to - from - wide) / (wide + pitch * 2.4)) + 1,
            );
            const period = groups > 1 ? (to - from - wide) / (groups - 1) : 0;
            const first = groups > 1 ? from : (from + to - wide) / 2;
            for (let i = 0; i < groups; i++) {
                const marks: Marks["stripes"] = [];
                for (let k = 0; k < group; k++) {
                    marks.push(stripeAt(first + i * period + k * tight));
                }
                // A group with one left out would say another number
                const all = last ? [last, ...marks] : marks;
                if (
                    all.some(
                        (x, k) => k > 0 && tooNear(all[k - 1], x, pitch * 0.25),
                    )
                ) {
                    continue;
                }
                stripes.push(...marks);
                last = marks[group - 1];
            }
        }
    }
    return { stripes, bars, chips };
};

/** Whether two stripes come nearer to each other than `least`. */
const tooNear = (
    [ax, ay, bx, by]: Marks["stripes"][number],
    [cx, cy, dx, dy]: Marks["stripes"][number],
    least: number,
) => {
    const [a, b, c, d] = [
        { x: ax, y: ay },
        { x: bx, y: by },
        { x: cx, y: cy },
        { x: dx, y: dy },
    ];
    return (
        toSegment(ax, ay, c, d) < least ||
        toSegment(bx, by, c, d) < least ||
        toSegment(cx, cy, a, b) < least ||
        toSegment(dx, dy, a, b) < least
    );
};
