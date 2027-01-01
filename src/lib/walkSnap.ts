/** Lays a measured way on the streets where it is clear which ones they are. */
import type { Spot } from "@/lib/walkTrail";

type Point = { x: number; y: number };

/** Streets as a net: ends of pieces which are joined share their number. */
export interface Streets {
    points: Point[];
    pieces: { a: number; b: number; street: number; length: number }[];
    /** The pieces at every point. */
    at: number[][];
    /** The pieces near a place. */
    near: (x: number, y: number) => Iterable<number>;
}

const GRID_M = 40;
/** Further from a street, the measured way is right. */
const REACH_M = 15;

/** `streets` are lists of points; the same place is the same crossing. */
export const streetNet = (streets: Point[][]): Streets => {
    const points: Point[] = [];
    const pieces: Streets["pieces"] = [];
    const at: number[][] = [];
    const known = new Map<string, number>();
    const grid = new Map<string, number[]>();
    const idOf = (point: Point) => {
        const key = `${Math.round(point.x * 10)},${Math.round(point.y * 10)}`;
        let id = known.get(key);
        if (id === undefined) {
            known.set(key, (id = points.length));
            points.push(point);
            at.push([]);
        }
        return id;
    };
    const cellOf = (v: number) => Math.floor(v / GRID_M);
    streets.forEach((line, street) => {
        for (let i = 1; i < line.length; i++) {
            const a = idOf(line[i - 1]);
            const b = idOf(line[i]);
            if (a === b) continue;
            const [p, q] = [points[a], points[b]];
            const id = pieces.length;
            const length = Math.hypot(q.x - p.x, q.y - p.y);
            pieces.push({ a, b, street, length });
            at[a].push(id);
            at[b].push(id);
            for (
                let x = cellOf(Math.min(p.x, q.x) - REACH_M);
                x <= cellOf(Math.max(p.x, q.x) + REACH_M);
                x++
            ) {
                for (
                    let y = cellOf(Math.min(p.y, q.y) - REACH_M);
                    y <= cellOf(Math.max(p.y, q.y) + REACH_M);
                    y++
                ) {
                    const key = `${x},${y}`;
                    const list = grid.get(key);
                    if (list) list.push(id);
                    else grid.set(key, [id]);
                }
            }
        }
    });
    return {
        points,
        pieces,
        at,
        near: (x, y) => grid.get(`${cellOf(x)},${cellOf(y)}`) ?? [],
    };
};

/** A place on a street, `f` of the piece from its first end; or none. */
interface Place {
    piece: number;
    f: number;
    x: number;
    y: number;
    /** How badly it fits this one position. */
    cost: number;
}

/** What it costs to stay with the measured position: about 11 m beside. */
const FREE_COST = 1.3;
/** To change between the streets and the open. */
const CHANGE_COST = 2.5;
const OTHER_STREET_COST = 0.4;
const MOST_PLACES = 5;

const placesAt = (way: Spot[], i: number, streets: Streets): Place[] => {
    const spot = way[i];
    const a = way[Math.max(0, i - 1)];
    const b = way[Math.min(way.length - 1, i + 1)];
    const walked = Math.hypot(b.x - a.x, b.y - a.y);
    /** The best place of each street. */
    const best = new Map<number, Place>();
    for (const id of streets.near(spot.x, spot.y)) {
        const piece = streets.pieces[id];
        const p = streets.points[piece.a];
        const q = streets.points[piece.b];
        const dx = (q.x - p.x) / piece.length;
        const dy = (q.y - p.y) / piece.length;
        const f = Math.min(
            1,
            Math.max(
                0,
                ((spot.x - p.x) * dx + (spot.y - p.y) * dy) / piece.length,
            ),
        );
        const x = p.x + (q.x - p.x) * f;
        const y = p.y + (q.y - p.y) * f;
        const away = Math.hypot(spot.x - x, spot.y - y);
        if (away > REACH_M) continue;
        const across =
            walked > 1
                ? 1 - Math.abs((b.x - a.x) * dx + (b.y - a.y) * dy) / walked
                : 0;
        const cost = (away / 7) ** 2 / 2 + across * 1.5;
        const old = best.get(piece.street);
        if (!old || cost < old.cost) {
            best.set(piece.street, { piece: id, f, x, y, cost });
        }
    }
    return [...best.values()]
        .sort((x, y) => x.cost - y.cost)
        .slice(0, MOST_PLACES);
};

/** Metres along the streets and the corners between, or null. */
const routeOf = (
    from: Place,
    to: Place,
    { pieces, at }: Streets,
    most: number,
): { length: number; via: number[] } | null => {
    if (from.piece === to.piece) {
        const { length } = pieces[from.piece];
        return { length: Math.abs(from.f - to.f) * length, via: [] };
    }
    const first = pieces[from.piece];
    const last = pieces[to.piece];
    const open: { node: number; sum: number; via: number[] }[] = [
        { node: first.a, sum: from.f * first.length, via: [first.a] },
        { node: first.b, sum: (1 - from.f) * first.length, via: [first.b] },
    ];
    const done = new Set<number>();
    let best: { length: number; via: number[] } | null = null;
    while (open.length) {
        let pick = 0;
        for (let i = 1; i < open.length; i++) {
            if (open[i].sum < open[pick].sum) pick = i;
        }
        const [{ node, sum, via }] = open.splice(pick, 1);
        if (sum > (best?.length ?? most)) break;
        if (done.has(node)) continue;
        done.add(node);
        if (node === last.a || node === last.b) {
            const rest = (node === last.a ? to.f : 1 - to.f) * last.length;
            const length = sum + rest;
            if (length <= (best?.length ?? most)) best = { length, via };
        }
        for (const id of at[node]) {
            const { a, b, length } = pieces[id];
            const next = a === node ? b : a;
            if (done.has(next) || sum + length > most) continue;
            open.push({ node: next, sum: sum + length, via: [...via, next] });
        }
    }
    return best;
};

/** The most likely way as a whole, so that it does not jump about. */
export const snapped = (way: Spot[], streets: Streets | null): Spot[] => {
    if (!streets || way.length < 2) return way;
    interface State {
        place: Place | null;
        cost: number;
        from: number;
        via: number[];
    }
    const all: State[][] = [];
    way.forEach((spot, i) => {
        const places = [null, ...placesAt(way, i, streets)];
        const before = all[i - 1];
        const old = way[i - 1];
        const straight = old ? Math.hypot(spot.x - old.x, spot.y - old.y) : 0;
        all.push(
            places.map((place) => {
                const own = place?.cost ?? FREE_COST;
                if (!before) return { place, cost: own, from: -1, via: [] };
                let best: State = { place, cost: Infinity, from: 0, via: [] };
                before.forEach((state, from) => {
                    let cost = state.cost + own;
                    let via: number[] = [];
                    if (!state.place !== !place) cost += CHANGE_COST;
                    else if (state.place && place) {
                        if (cost >= best.cost) return;
                        const route = routeOf(
                            state.place,
                            place,
                            streets,
                            straight * 1.6 + 20,
                        );
                        if (!route) return;
                        via = route.via;
                        cost += Math.abs(route.length - straight) / 5;
                        const { pieces } = streets;
                        if (
                            pieces[state.place.piece].street !==
                            pieces[place.piece].street
                        ) {
                            cost += OTHER_STREET_COST;
                        }
                    }
                    if (cost < best.cost) best = { place, cost, from, via };
                });
                return best;
            }),
        );
    });

    let pick = all[all.length - 1].reduce(
        (best, state, i, list) => (state.cost < list[best].cost ? i : best),
        0,
    );
    const states: State[] = [];
    for (let i = all.length - 1; i >= 0; i--) {
        const state = all[i][pick];
        states.unshift(state);
        pick = state.from;
    }
    return states.flatMap(({ place, via }, i): Spot[] => {
        const spot = way[i];
        if (!place) return [spot];
        const corners = via.map((id) => ({
            ...streets.points[id],
            t: spot.t,
            on: true,
        }));
        return [...corners, { x: place.x, y: place.y, t: spot.t, on: true }];
    });
};
