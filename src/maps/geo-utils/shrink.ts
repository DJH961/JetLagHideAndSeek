/**
 * Shrinks polygons on a flat map: what is left is what lies farther than a
 * distance from every edge. The general buffer of ArcGIS takes ten times as
 * long, and with thousands of borders that is many seconds on a phone.
 *
 * Every edge is moved inwards, with short lines around the corners. Of these
 * lines the parts which are too near to any other edge are cut off. The rest
 * is the new edge and only has to be joined up.
 */
import type { Position } from "./plane";
import { atOnce, type Steps } from "./steps";

export type Ring = Position[];
export type Box = [number, number, number, number];

/** Ends this near to each other belong together, in metres. */
const JOIN = 3;
/** Where lines meet at a sharp angle, rounding moves their ends this far. */
const FAR_JOIN = 150;
/** Shorter pieces come from rounding. */
const TINY = 1e-4;

export const boxOf = (rings: Ring[]): Box => {
    const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const ring of rings) {
        for (const [x, y] of ring) {
            if (x < box[0]) box[0] = x;
            if (y < box[1]) box[1] = y;
            if (x > box[2]) box[2] = x;
            if (y > box[3]) box[3] = y;
        }
    }
    return box;
};

/** Positive for rings which run counterclockwise, with the inside on the left. */
export const signedArea = (ring: Ring) => {
    let sum = 0;
    const [x0, y0] = ring[0];
    for (let i = 1; i < ring.length; i++) {
        const [ax, ay] = ring[i - 1];
        const [bx, by] = ring[i];
        sum += (ax - x0) * (by - y0) - (bx - x0) * (ay - y0);
    }
    return sum / 2;
};

/** Douglas-Peucker for a closed ring, in place of ones for lines. */
export const thinOut = (ring: Ring, tolerance: number): Ring => {
    const last = ring.length - 1;
    if (last < 4) return ring;
    // From two corners which stay: the first, and the farthest from it
    let far = 0;
    let most = -1;
    for (let i = 1; i < last; i++) {
        const away =
            (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2;
        if (away > most) [most, far] = [away, i];
    }
    const keep = new Uint8Array(ring.length);
    keep[0] = keep[far] = keep[last] = 1;
    const open = [0, far, far, last];
    while (open.length) {
        const to = open.pop()!;
        const from = open.pop()!;
        const [ax, ay] = ring[from];
        const dx = ring[to][0] - ax;
        const dy = ring[to][1] - ay;
        const length2 = dx * dx + dy * dy;
        let worst = tolerance * tolerance;
        let at = -1;
        for (let i = from + 1; i < to; i++) {
            const px = ring[i][0] - ax;
            const py = ring[i][1] - ay;
            const t = length2
                ? Math.max(0, Math.min(1, (px * dx + py * dy) / length2))
                : 0;
            const off = (px - t * dx) ** 2 + (py - t * dy) ** 2;
            if (off > worst) [worst, at] = [off, i];
        }
        if (at < 0) continue;
        keep[at] = 1;
        open.push(from, at, at, to);
    }
    return ring.filter((_, i) => keep[i]);
};

interface Piece {
    from: Position;
    to: Position;
    next?: Piece;
    /** Already the next of another one. */
    taken?: boolean;
    used?: boolean;
}

/**
 * Outer rings run counterclockwise and holes clockwise, in and out. `round`
 * is how far a rounded corner may be off. Null when the new edge could not be
 * joined up, which is rare.
 */
export function* shrinkSteps(
    rings: Ring[],
    distance: number,
    round: number,
): Steps<Ring[] | null> {
    /* All edges, and in a grid those near a place */
    const total = rings.reduce((sum, ring) => sum + ring.length - 1, 0);
    const ax = new Float64Array(total);
    const ay = new Float64Array(total);
    const ux = new Float64Array(total);
    const uy = new Float64Array(total);
    const len = new Float64Array(total);
    const starts: number[] = [];
    let count = 0;
    for (const ring of rings) {
        starts.push(count);
        for (let i = 0; i + 1 < ring.length; i++) {
            const dx = ring[i + 1][0] - ring[i][0];
            const dy = ring[i + 1][1] - ring[i][1];
            const length = Math.hypot(dx, dy);
            if (length < TINY) continue;
            ax[count] = ring[i][0];
            ay[count] = ring[i][1];
            ux[count] = dx / length;
            uy[count] = dy / length;
            len[count++] = length;
        }
    }
    starts.push(count);

    const [west, south, east, north] = boxOf(rings);
    const cell = Math.max(
        distance / 2,
        50,
        (east - west) / 200,
        (north - south) / 200,
    );
    const columns = Math.floor((east - west) / cell) + 1;
    const rows = Math.floor((north - south) / cell) + 1;
    const column = (x: number) =>
        Math.max(0, Math.min(columns - 1, Math.floor((x - west) / cell)));
    const row = (y: number) =>
        Math.max(0, Math.min(rows - 1, Math.floor((y - south) / cell)));
    const grid: number[][] = [];
    for (let i = 0; i < count; i++) {
        const bx = ax[i] + ux[i] * len[i];
        const by = ay[i] + uy[i] * len[i];
        const right = column(Math.max(ax[i], bx));
        const top = row(Math.max(ay[i], by));
        for (let r = row(Math.min(ay[i], by)); r <= top; r++) {
            for (let c = column(Math.min(ax[i], bx)); c <= right; c++) {
                (grid[r * columns + c] ??= []).push(i);
            }
        }
    }

    const reach = distance - 1e-5;
    const reach2 = reach * reach;
    const seen = new Int32Array(count).fill(-1);
    let turn = 0;
    /** What is left of the line at hand: from, to, from, to. */
    let left: number[] = [];

    /** Cuts off what is too near to edge `i`, of p + t * d. */
    const cut = (i: number, px: number, py: number, dx: number, dy: number) => {
        const qx = px - ax[i];
        const qy = py - ay[i];
        const along = qx * ux[i] + qy * uy[i];
        const off = qy * ux[i] - qx * uy[i];
        const dAlong = dx * ux[i] + dy * uy[i];
        const dOff = dy * ux[i] - dx * uy[i];
        let enter = Infinity;
        let leave = -Infinity;
        // Around both ends
        for (let end = 0; end < 2; end++) {
            const beside = end ? along - len[i] : along;
            const half = beside * dAlong + off * dOff;
            const root = half * half - beside * beside - off * off + reach2;
            if (root <= 0) continue;
            const width = Math.sqrt(root);
            if (-half - width < enter) enter = -half - width;
            if (-half + width > leave) leave = -half + width;
        }
        // Beside the edge
        let from = -Infinity;
        let to = Infinity;
        if (Math.abs(dAlong) > 1e-12) {
            const a = -along / dAlong;
            const b = (len[i] - along) / dAlong;
            from = Math.min(a, b);
            to = Math.max(a, b);
        } else if (along < 0 || along > len[i]) to = -Infinity;
        if (Math.abs(dOff) > 1e-12) {
            const a = (-reach - off) / dOff;
            const b = (reach - off) / dOff;
            from = Math.max(from, Math.min(a, b));
            to = Math.min(to, Math.max(a, b));
        } else if (Math.abs(off) >= reach) to = -Infinity;
        if (from < to) {
            if (from < enter) enter = from;
            if (to > leave) leave = to;
        }
        if (enter >= leave) return;
        for (let k = 0; k < left.length; k += 2) {
            if (left[k] >= leave || left[k + 1] <= enter) continue;
            const rest: number[] = [];
            for (let j = 0; j < left.length; j += 2) {
                const a = left[j];
                const b = left[j + 1];
                if (a >= leave || b <= enter) rest.push(a, b);
                else {
                    if (enter - a > TINY) rest.push(a, enter);
                    if (b - leave > TINY) rest.push(leave, b);
                }
            }
            left = rest;
            return;
        }
    };

    const pieces: Piece[] = [];
    /** Whether the line at hand is whole up to its end, and by which piece. */
    let running: Piece | undefined;

    const line = (
        own: number,
        first: number,
        end: number,
        px: number,
        py: number,
        dx: number,
        dy: number,
        length: number,
    ) => {
        left = [0, length];
        const mark = turn++;
        seen[own] = mark;
        const size = end - first;
        // Mostly those next to it already cover it
        for (let k = 1; k <= 8 && 2 * k < size && left.length; k++) {
            for (const i of [
                first + ((own - first + k) % size),
                first + ((own - first - k + size) % size),
            ]) {
                if (seen[i] === mark) continue;
                seen[i] = mark;
                cut(i, px, py, dx, dy);
            }
        }
        if (left.length) {
            const qx = px + dx * length;
            const qy = py + dy * length;
            const l = column(Math.min(px, qx) - distance);
            const r = column(Math.max(px, qx) + distance);
            const t = row(Math.max(py, qy) + distance);
            for (
                let j = row(Math.min(py, qy) - distance);
                j <= t && left.length;
                j++
            ) {
                for (let c = l; c <= r && left.length; c++) {
                    const near = grid[j * columns + c];
                    if (!near) continue;
                    for (const i of near) {
                        if (seen[i] === mark) continue;
                        seen[i] = mark;
                        cut(i, px, py, dx, dy);
                        if (!left.length) break;
                    }
                }
            }
        }
        let last: Piece | undefined;
        for (let k = 0; k < left.length; k += 2) {
            const piece: Piece = {
                from: [px + dx * left[k], py + dy * left[k]],
                to: [px + dx * left[k + 1], py + dy * left[k + 1]],
            };
            if (left[k] === 0 && running) {
                running.next = piece;
                piece.taken = true;
            }
            pieces.push(piece);
            last = left[k + 1] === length ? piece : undefined;
        }
        running = last;
    };

    for (let k = 0; k + 1 < starts.length; k++) {
        const first = starts[k];
        const end = starts[k + 1];
        if (end - first < 3) continue;
        running = undefined;
        for (let i = first; i < end; i++) {
            if (i % 256 === 255) yield;
            line(
                i,
                first,
                end,
                ax[i] - uy[i] * distance,
                ay[i] + ux[i] * distance,
                ux[i],
                uy[i],
                len[i],
            );
            const j = i + 1 < end ? i + 1 : first;
            const cross = ux[i] * uy[j] - uy[i] * ux[j];
            const dot = ux[i] * ux[j] + uy[i] * uy[j];
            const angle = Math.atan2(cross, dot);
            if (angle >= 0) {
                running = undefined;
                continue;
            }
            // Around the corner, along lines which touch the circle
            const step = Math.acos(distance / (distance + round));
            const parts = Math.max(1, Math.ceil(-angle / (2 * step)));
            const turned = angle / parts;
            const side = distance * Math.tan(-turned / 2);
            if (side < TINY) continue;
            let x = ax[j] - uy[i] * distance;
            let y = ay[j] + ux[i] * distance;
            const to = Math.atan2(uy[i], ux[i]);
            for (let part = 0; part <= parts; part++) {
                const dx = Math.cos(to + turned * part);
                const dy = Math.sin(to + turned * part);
                const length = part === 0 || part === parts ? side : 2 * side;
                line(i, first, end, x, y, dx, dy, length);
                x += dx * length;
                y += dy * length;
            }
        }
    }

    /* Join the ends which meet: the nearest ones first */
    yield;
    const waiting = new Map<string, Piece[]>();
    const place = (at: Position, dx = 0, dy = 0) =>
        `${Math.floor(at[0] / JOIN) + dx},${Math.floor(at[1] / JOIN) + dy}`;
    let missing = 0;
    for (const piece of pieces) {
        if (piece.taken) continue;
        missing++;
        const key = place(piece.from);
        if (waiting.has(key)) waiting.get(key)!.push(piece);
        else waiting.set(key, [piece]);
    }
    const pairs: { a: Piece; b: Piece; gap: number }[] = [];
    for (const a of pieces) {
        if (a.next) continue;
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                for (const b of waiting.get(place(a.to, dx, dy)) ?? []) {
                    const gap = Math.hypot(
                        a.to[0] - b.from[0],
                        a.to[1] - b.from[1],
                    );
                    if (gap <= JOIN) pairs.push({ a, b, gap });
                }
            }
        }
    }
    const join = () => {
        pairs.sort((x, y) => x.gap - y.gap);
        for (const { a, b } of pairs) {
            if (a.next || b.taken) continue;
            a.next = b;
            b.taken = true;
            missing--;
        }
    };
    join();
    if (missing > 0) {
        /** Whether a place is on the new edge, give or take the rounding. */
        const isOnEdge = (x: number, y: number) => {
            let nearest = Infinity;
            for (let i = 0; i < count; i++) {
                const px = x - ax[i];
                const py = y - ay[i];
                const t = Math.max(
                    0,
                    Math.min(len[i], px * ux[i] + py * uy[i]),
                );
                const dx = px - t * ux[i];
                const dy = py - t * uy[i];
                nearest = Math.min(nearest, dx * dx + dy * dy);
            }
            return Math.abs(Math.sqrt(nearest) - distance) < 2 + 2 * round;
        };
        const ends = pieces.filter((x) => !x.next);
        const begins = pieces.filter((x) => !x.taken);
        pairs.length = 0;
        for (const a of ends) {
            for (const b of begins) {
                const dx = b.from[0] - a.to[0];
                const dy = b.from[1] - a.to[1];
                const gap = Math.hypot(dx, dy);
                if (
                    gap <= FAR_JOIN &&
                    [0.25, 0.5, 0.75].every((t) =>
                        isOnEdge(a.to[0] + t * dx, a.to[1] + t * dy),
                    )
                ) {
                    pairs.push({ a, b, gap });
                }
            }
        }
        join();
    }
    if (missing > 0) return null;

    yield;
    const found: Ring[] = [];
    for (const piece of pieces) {
        if (piece.used) continue;
        const ring: Ring = [];
        for (let at = piece; !at.used; at = at.next!) {
            at.used = true;
            ring.push(at.from);
            // Rounding left a gap before the next line
            const [x, y] = at.next!.from;
            if (Math.hypot(at.to[0] - x, at.to[1] - y) > 1) ring.push(at.to);
        }
        ring.push(ring[0]);
        if (ring.length > 3 && Math.abs(signedArea(ring)) > 1) {
            found.push(ring);
        }
    }
    return found;
}

export const shrinkRings = (rings: Ring[], distance: number, round: number) =>
    atOnce(shrinkSteps(rings, distance, round));
