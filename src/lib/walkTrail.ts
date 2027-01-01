/**
 * The search trail as a net of streets: every place once, with the times it
 * was visited. All in metres on a flat map, as it is only about one zone.
 */
import type { Step } from "@/lib/endgameWalk";

export interface Spot {
    x: number;
    y: number;
    /** Seconds; null for walks of older versions. */
    t: number | null;
    /** Laid on a street. */
    on?: boolean;
}

export interface Edge {
    a: number;
    b: number;
    length: number;
    /** When it was walked, first to last; coming back counts, turning not. */
    visits: (number | null)[];
    /** How often, without the small faults of GPS. */
    times: number;
}

export interface Trail {
    nodes: { x: number; y: number }[];
    edges: Edge[];
    /** The edges at every node. */
    at: number[][];
    /** The way itself, only where nothing newer lies on it. Oldest first. */
    lines: { node: number; t: number | null }[][];
    /** The whole net in long lines, each edge once, straight on at junctions. */
    strokes: Stroke[];
}

export interface Stroke {
    nodes: number[];
    /** Edge `i` is between the nodes `i` and `i + 1`. */
    edges: number[];
}

const far = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y);

/** Metres east and south of a place, and back. */
export const flatMap = (lat0: number, lng0: number) => {
    const north = 111_195;
    const east = north * Math.cos((lat0 * Math.PI) / 180);
    return {
        to: (lat: number, lng: number) => ({
            x: (lng - lng0) * east,
            y: (lat0 - lat) * north,
        }),
        back: (x: number, y: number): [lat: number, lng: number] => [
            lat0 - y / north,
            lng0 + x / east,
        ],
    };
};

/** The ways without a gap. */
export const waysOf = (
    steps: Step[],
    to: (lat: number, lng: number) => { x: number; y: number },
) => {
    const ways: Spot[][] = [];
    for (const [lat, lng, start, at] of steps) {
        if (start || ways.length === 0) ways.push([]);
        ways[ways.length - 1].push({ ...to(lat, lng), t: at ?? null });
    }
    return ways;
};

const STAY_M = 12;
/** So much way without leaving the spot is GPS wandering about. */
const STAY_WAY_M = 40;

/** Standing still is one spot, however much GPS wanders. */
export const withoutStays = (way: Spot[]) => {
    const result: Spot[] = [];
    for (let i = 0; i < way.length; ) {
        let end = i;
        let walked = 0;
        while (end + 1 < way.length && far(way[i], way[end + 1]) < STAY_M) {
            walked += far(way[end], way[end + 1]);
            end++;
        }
        if (walked > STAY_WAY_M) {
            const all = way.slice(i, end + 1);
            const middle = (list: number[]) =>
                list.sort((a, b) => a - b)[list.length >> 1];
            const spot = {
                x: middle(all.map((s) => s.x)),
                y: middle(all.map((s) => s.y)),
            };
            // Both ends, as the time goes on while standing
            result.push({ ...spot, t: way[i].t }, { ...spot, t: way[end].t });
            i = end + 1;
        } else result.push(way[i++]);
    }
    return result;
};

/** Takes the small zigzag of GPS out; the ends stay. */
export const smooth = (way: Spot[], rounds = 2) => {
    let list = way;
    for (let n = 0; n < rounds; n++) {
        list = list.map((spot, i) => {
            const before = list[i - 1];
            const after = list[i + 1];
            if (!before || !after) return spot;
            return {
                ...spot,
                x: (before.x + 2 * spot.x + after.x) / 4,
                y: (before.y + 2 * spot.y + after.y) / 4,
            };
        });
    }
    return list;
};

const PIECE_M = 4;

/** With a spot at least every few metres; corners stay where they are. */
const filled = (way: Spot[]) => {
    const list: Spot[] = way.slice(0, 1);
    for (let i = 1; i < way.length; i++) {
        const a = way[i - 1];
        const b = way[i];
        const length = far(a, b);
        if (length < 0.3) {
            list[list.length - 1] = { ...list[list.length - 1], t: b.t };
            continue;
        }
        const count = Math.ceil(length / PIECE_M);
        for (let k = 1; k <= count; k++) {
            const f = k / count;
            list.push({
                x: a.x + (b.x - a.x) * f,
                y: a.y + (b.y - a.y) * f,
                t: a.t === null || b.t === null ? b.t : a.t + (b.t - a.t) * f,
                on: k === count ? b.on : a.on && b.on,
            });
        }
    }
    return list;
};

/** On measured ways the same place is this near, and stays it until so far. */
const SAME_M = 9;
const STILL_SAME_M = 12;
/** On streets the place is exact: beside the street, and along it. */
const BESIDE_M = 1.2;
const ALONG_M = 2.7;
/** Nearer than this it is the same place in every direction. */
const TOUCH_M = 2.2;
/** After so much of a way, coming near is coming back. */
const LOOP_M = 35;
/** So far away one has really left. */
export const LEFT_M = 20;
const STILL_SAME_WAY = Math.cos((38 * Math.PI) / 180);
/** A street crossing at a slant is not the same one. */
const SAME_WAY = Math.cos((25 * Math.PI) / 180);
/** So many pieces further on, it still has to be the same street. */
const AHEAD = 5;

const GRID_M = STILL_SAME_M;
/** Numbers as keys: text would be slow on a phone. */
export const cellKey = (col: number, row: number) => col * 1_000_003 + row;
const keyOf = (a: number, b: number) =>
    a < b ? a * 1_000_003 + b : b * 1_000_003 + a;

interface Node {
    x: number;
    y: number;
    /** Direction of the way when it was made, and of the last pass. */
    dx: number;
    dy: number;
    hx: number;
    hy: number;
    /** Metres of the whole walk at the last pass. */
    along: number;
    on?: boolean;
}

const headingAt = (spots: Spot[], i: number): [dx: number, dy: number] => {
    const a = spots[Math.max(0, i - 2)];
    const b = spots[Math.min(spots.length - 1, i + 2)];
    const length = far(a, b) || 1;
    return [(b.x - a.x) / length, (b.y - a.y) / length];
};

/** Lays all ways into one net, a second walk along a street on the first. */
export const trailOf = (ways: Spot[][]): Trail => {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const at: number[][] = [];
    const byKey = new Map<number, number>();
    const grid = new Map<number, number[]>();
    /** Everything walked so far, to tell whether one has left a place. */
    const walked: { x: number; y: number }[] = [];
    /** Place in `walked` of the last pass over an edge. */
    const passed: number[] = [];
    /** Which pass over an edge was the last one. */
    const newest: number[] = [];
    const passes: {
        edge: number;
        from: number;
        to: number;
        t0: any;
        t: any;
    }[][] = [];
    let count = 0;
    let along = 0;

    const nodeAt = (spot: Spot, dx: number, dy: number) => {
        const id = nodes.length;
        nodes.push({
            x: spot.x,
            y: spot.y,
            dx,
            dy,
            hx: dx,
            hy: dy,
            along,
            on: spot.on,
        });
        at.push([]);
        const key = cellKey(
            Math.floor(spot.x / GRID_M),
            Math.floor(spot.y / GRID_M),
        );
        const list = grid.get(key);
        if (list) list.push(id);
        else grid.set(key, [id]);
        return id;
    };

    const edgeOf = (a: number, b: number) => {
        const key = keyOf(a, b);
        const known = byKey.get(key);
        if (known !== undefined) return known;
        const id = edges.length;
        const length = far(nodes[a], nodes[b]);
        edges.push({ a, b, length, visits: [], times: 0 });
        byKey.set(key, id);
        at[a].push(id);
        at[b].push(id);
        passed.push(-1);
        newest.push(-1);
        return id;
    };

    /** The way through the net, if it is not a detour. */
    const through = (from: number, to: number, most: number) => {
        const best = new Map([[from, 0]]);
        const via = new Map<number, number>();
        const open = [from];
        while (open.length) {
            let pick = 0;
            for (let i = 1; i < open.length; i++) {
                if (best.get(open[i])! < best.get(open[pick])!) pick = i;
            }
            const [node] = open.splice(pick, 1);
            if (node === to) break;
            for (const id of at[node]) {
                const { a, b, length } = edges[id];
                const next = a === node ? b : a;
                const sum = best.get(node)! + length;
                if (sum > most || sum >= (best.get(next) ?? Infinity)) continue;
                best.set(next, sum);
                via.set(next, node);
                if (!open.includes(next)) open.push(next);
            }
        }
        if (!best.has(to)) return null;
        const way = [to];
        while (way[0] !== from) way.unshift(via.get(way[0])!);
        return way;
    };

    const hasLeft = (edge: Edge, since: number) => {
        const { x, y } = nodes[edge.a];
        for (let i = since + 1; i < walked.length; i++) {
            if (Math.hypot(walked[i].x - x, walked[i].y - y) > LEFT_M) {
                return true;
            }
        }
        return false;
    };

    const findNode = (
        spot: Spot,
        dx: number,
        dy: number,
        known: boolean,
    ): number | null => {
        const reach = known ? STILL_SAME_M : SAME_M;
        const turned = known ? STILL_SAME_WAY : SAME_WAY;
        let best: number | null = null;
        let least = Infinity;
        const col = Math.floor(spot.x / GRID_M);
        const row = Math.floor(spot.y / GRID_M);
        for (let i = col - 1; i <= col + 1; i++) {
            for (let j = row - 1; j <= row + 1; j++) {
                for (const id of grid.get(cellKey(i, j)) ?? []) {
                    const node = nodes[id];
                    const mx = spot.x - node.x;
                    const my = spot.y - node.y;
                    const away = Math.hypot(mx, my);
                    if (away > reach || away >= least) continue;
                    const back = dx * node.hx + dy * node.hy < -0.5;
                    if (!back && along - node.along < LOOP_M) continue;
                    if (away > TOUCH_M || !spot.on !== !node.on) {
                        const same = Math.abs(dx * node.dx + dy * node.dy);
                        if (same < turned) continue;
                    }
                    if (spot.on && node.on) {
                        const side = Math.abs(node.dx * my - node.dy * mx);
                        const ahead = Math.abs(node.dx * mx + node.dy * my);
                        if (
                            away > TOUCH_M &&
                            (side > BESIDE_M || ahead > ALONG_M)
                        ) {
                            continue;
                        }
                    }
                    best = id;
                    least = away;
                }
            }
        }
        return best;
    };

    for (const way of ways) {
        const spots = filled(way);
        const pass: (typeof passes)[number] = [];
        passes.push(pass);
        let here: number | null = null;
        let time: number | null = null;
        let known = false;
        /** After changing on or off a known way: slantwise, not in a jump. */
        let hold = 0;

        spots.forEach((spot, i) => {
            const step = i ? far(spots[i - 1], spot) : 0;
            along += step;
            walked.push(spot);
            const [dx, dy] = headingAt(spots, i);
            let found = findNode(spot, dx, dy, known);
            let joined = found !== null;
            if (found !== null && !known) {
                const node = nodes[found];
                const j = Math.min(spots.length - 1, i + AHEAD);
                joined =
                    Math.abs(dx * node.dx + dy * node.dy) >= SAME_WAY &&
                    findNode(spots[j], ...headingAt(spots, j), true) !== null;
                // Only crossing it, they share this one place at most
                if (!joined && far(spot, node) > TOUCH_M) found = null;
            }
            const last = i === spots.length - 1;
            if (here !== null && joined !== known) {
                const off = joined
                    ? far(spot, nodes[found!])
                    : far(spots[i - 1], nodes[here]);
                hold = off > PIECE_M ? off : 0;
            }
            known = joined;
            hold -= step;
            if (hold > 0 && !last) return;

            const next = found ?? nodeAt(spot, dx, dy);
            if (here !== null && next !== here) {
                const direct = byKey.has(keyOf(here, next));
                const gap = far(nodes[here], nodes[next]);
                const way =
                    (!direct &&
                        found !== null &&
                        through(here, next, gap * 1.6 + 6)) ||
                    ([here, next] as number[]);
                for (let k = 1; k < way.length; k++) {
                    const id = edgeOf(way[k - 1], way[k]);
                    const edge = edges[id];
                    if (passed[id] < 0 || hasLeft(edge, passed[id])) {
                        edge.visits.push(spot.t);
                    }
                    passed[id] = walked.length - 1;
                    newest[id] = count++;
                    pass.push({
                        edge: id,
                        from: way[k - 1],
                        to: way[k],
                        t0: k === 1 ? time : spot.t,
                        t: spot.t,
                    });
                }
            }
            const node = nodes[next];
            node.along = along;
            node.hx = dx;
            node.hy = dy;
            here = next;
            time = spot.t;
        });
        if (pass.length === 0 && here !== null) {
            // One place alone is a dot
            pass.push({ edge: -1, from: here, to: here, t0: time, t: time });
        }
    }

    const stubs = stubsOf(nodes, edges, at, passes);
    const lines: Trail["lines"] = [];
    let index = 0;
    for (const pass of passes) {
        let line: Trail["lines"][number] | null = null;
        for (const { edge, from, to, t0, t } of pass) {
            if (edge < 0) {
                lines.push([{ node: from, t }]);
                continue;
            }
            const shown = newest[edge] === index++ && !stubs.has(edge);
            if (!shown) {
                line = null;
                continue;
            }
            if (!line) lines.push((line = [{ node: from, t: t0 }]));
            line.push({ node: to, t });
        }
    }

    const left = edges.map((edge, i) =>
        stubs.has(i) ? 0 : edge.visits.length,
    );
    const net = at.map((list) => list.filter((id) => !stubs.has(id)));
    settleTimes(edges, net, left);
    edges.forEach((edge, i) => (edge.times = left[i]));
    const pairs = straightOn(nodes, edges, net);
    settlePlaces(nodes, edges, net, pairs);
    return { nodes, edges, at: net, lines, strokes: strokesOf(edges, pairs) };
};

/** A dead end shorter than this is GPS, not a way. */
const STUB_M = 10;

/** Edges of short dead ends, but not where the walk begins or ends. */
const stubsOf = (
    nodes: Node[],
    edges: Edge[],
    at: number[][],
    passes: { from: number; to: number }[][],
) => {
    const keep = new Set<number>();
    for (const pass of passes) {
        if (!pass.length) continue;
        keep.add(pass[0].from);
        keep.add(pass[pass.length - 1].to);
    }
    const stubs = new Set<number>();
    nodes.forEach((_, start) => {
        if (at[start].length !== 1 || keep.has(start)) return;
        const way: number[] = [];
        let node = start;
        let length = 0;
        for (;;) {
            const next = at[node].find((id) => !way.includes(id));
            if (next === undefined) return;
            way.push(next);
            length += edges[next].length;
            if (length > STUB_M) return;
            node = edges[next].a === node ? edges[next].b : edges[next].a;
            if (at[node].length > 2) break;
            if (keep.has(node)) return;
        }
        way.forEach((id) => stubs.add(id));
    });
    return stubs;
};

/** Shorter than this, another number of visits is a fault. */
const FAULT_M = 12;

/** Evens out short parts whose number differs from the street around them. */
const settleTimes = (edges: Edge[], at: number[][], times: number[]) => {
    const seen = new Set<number>();
    const other = (id: number, node: number) =>
        edges[id].a === node ? edges[id].b : edges[id].a;
    /** From an edge on, up to the next junction or end. */
    const follow = (id: number, node: number) => {
        const list: number[] = [];
        let edge = id;
        let end = node;
        while (at[end].length === 2) {
            const next = at[end][0] === edge ? at[end][1] : at[end][0];
            if (next === id || seen.has(next)) break;
            seen.add(next);
            list.push(next);
            end = other(next, end);
            edge = next;
        }
        return list;
    };
    edges.forEach((first, id) => {
        if (times[id] === 0 || seen.has(id)) return;
        seen.add(id);
        const chain = [
            ...follow(id, first.a).reverse(),
            id,
            ...follow(id, first.b),
        ];
        for (;;) {
            const runs: { from: number; to: number; length: number }[] = [];
            chain.forEach((edge, i) => {
                const run = runs[runs.length - 1];
                if (run && times[chain[run.from]] === times[edge]) {
                    run.to = i;
                    run.length += edges[edge].length;
                } else
                    runs.push({ from: i, to: i, length: edges[edge].length });
            });
            if (runs.length < 2) return;
            const short = runs.reduce((a, b) => (b.length < a.length ? b : a));
            if (short.length >= FAULT_M) return;
            const i = runs.indexOf(short);
            const beside = [runs[i - 1], runs[i + 1]].filter(Boolean);
            const main = beside.reduce((a, b) => (b.length > a.length ? b : a));
            const value = times[chain[main.from]];
            for (let k = short.from; k <= short.to; k++)
                times[chain[k]] = value;
        }
    });
};

/** Straight on through a junction, at most this much to a side. */
const STRAIGHT = Math.cos((50 * Math.PI) / 180);
/** Nodes this far away tell the direction better than the next one. */
const DIRECTION_M = 12;

const otherEnd = ({ a, b }: Edge, node: number) => (a === node ? b : a);

/** At every node, the edges which go on into each other. */
type Pairs = [a: number, b: number][][];

const straightOn = (
    nodes: { x: number; y: number }[],
    edges: Edge[],
    at: number[][],
): Pairs =>
    at.map((list, node) => {
        if (list.length < 2) return [];
        if (list.length === 2) return [[list[0], list[1]]];
        const from = nodes[node];
        const ways = list.map((id) => {
            let edge = id;
            let end = otherEnd(edges[id], node);
            while (
                at[end].length === 2 &&
                far(from, nodes[end]) < DIRECTION_M
            ) {
                edge = at[end][0] === edge ? at[end][1] : at[end][0];
                end = otherEnd(edges[edge], end);
                if (end === node) break;
            }
            const length = far(from, nodes[end]) || 1;
            return {
                x: (nodes[end].x - from.x) / length,
                y: (nodes[end].y - from.y) / length,
            };
        });
        const options = list
            .flatMap((a, i) =>
                list.slice(i + 1).map((b, k) => {
                    const [p, q] = [ways[i], ways[i + 1 + k]];
                    return { a, b, straight: -(p.x * q.x + p.y * q.y) };
                }),
            )
            .filter((x) => x.straight > STRAIGHT)
            .sort((x, y) => y.straight - x.straight);
        const used = new Set<number>();
        const pairs: Pairs[number] = [];
        for (const { a, b } of options) {
            if (used.has(a) || used.has(b)) continue;
            used.add(a).add(b);
            pairs.push([a, b]);
        }
        return pairs;
    });

const SETTLE_ROUNDS = 8;

/**
 * Takes out the small jumps where a measured way joins another one. Places on
 * streets are exact and stay.
 */
const settlePlaces = (
    nodes: Node[],
    edges: Edge[],
    at: number[][],
    pairs: Pairs,
) => {
    for (let n = 0; n < SETTLE_ROUNDS; n++) {
        const moved = nodes.map((node, id) => {
            // An end at a junction stays on the line it ends at
            if (node.on || !pairs[id].length) return null;
            let [x, y] = [0, 0];
            for (const edge of pairs[id].flat()) {
                const beside = nodes[otherEnd(edges[edge], id)];
                x += beside.x;
                y += beside.y;
            }
            const count = pairs[id].length * 2;
            return {
                x: (node.x + x / count) / 2,
                y: (node.y + y / count) / 2,
            };
        });
        moved.forEach((place, id) => place && Object.assign(nodes[id], place));
    }
    for (const edge of edges) {
        if (at[edge.a].length) edge.length = far(nodes[edge.a], nodes[edge.b]);
    }
};

const strokesOf = (edges: Edge[], pairs: Pairs): Stroke[] => {
    const seen = new Set<number>();
    const follow = (id: number, node: number) => {
        const list: { node: number; edge: number }[] = [];
        let [edge, end] = [id, node];
        for (;;) {
            const pair = pairs[end].find((x) => x.includes(edge));
            const next = pair && (pair[0] === edge ? pair[1] : pair[0]);
            if (next === undefined || seen.has(next)) return list;
            seen.add(next);
            end = otherEnd(edges[next], end);
            list.push({ node: end, edge: next });
            edge = next;
        }
    };
    const strokes: Stroke[] = [];
    edges.forEach((first, id) => {
        if (first.times === 0 || seen.has(id)) return;
        seen.add(id);
        const back = follow(id, first.a).reverse();
        const on = follow(id, first.b);
        strokes.push({
            nodes: [
                ...back.map((x) => x.node),
                first.a,
                first.b,
                ...on.map((x) => x.node),
            ],
            edges: [...back.map((x) => x.edge), id, ...on.map((x) => x.edge)],
        });
    });
    return strokes;
};

/** The times of the nearest place on the trail, if it is near enough. */
export const visitsAt = (
    { nodes, edges }: Pick<Trail, "nodes" | "edges">,
    x: number,
    y: number,
    reach: number,
) => {
    let best: Edge | null = null;
    let least = reach;
    for (const edge of edges) {
        if (edge.times === 0) continue;
        const away = toSegment(x, y, nodes[edge.a], nodes[edge.b]);
        // Where the count was evened out, the place beside it knows more
        const score = away + (edge.visits.length === edge.times ? 0 : FAULT_M);
        if (away <= reach && (!best || score < least)) {
            best = edge;
            least = score;
        }
    }
    return best?.visits ?? null;
};

export const toSegment = (
    x: number,
    y: number,
    a: { x: number; y: number },
    b: { x: number; y: number },
) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const square = dx * dx + dy * dy;
    const f = square
        ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / square))
        : 0;
    return Math.hypot(x - a.x - dx * f, y - a.y - dy * f);
};
