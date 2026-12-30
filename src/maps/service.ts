/*
 * Which stations of the game have a bus or train at all, from an area pack's
 * timetable as `scripts/areas/build_service.py` sums it up in `service.json`.
 */
import { persistentAtom } from "@nanostores/persistent";
import _ from "lodash";
import { atom } from "nanostores";

import { packById, publicAreaFile } from "@/lib/areas";
import type { StationPlace } from "@/maps/api";

/** Departures of one day: count, first and last minute, one digit an hour. */
type Profile = [number, number, number, string];

export interface ServiceData {
    made: string;
    until: string;
    days: string[];
    /** "1" for a weekday of the school holidays or a public holiday. */
    holidays: string;
    profiles: Profile[];
    stops: [
        name: string,
        lat: number,
        lng: number,
        /** 1: school buses only, 2: probably, judged on school weeks. */
        kind: number,
        /** The profile of a usual school day. */
        usual: number,
        profiles: number[],
        /** For each day, which of `profiles`. */
        pattern: string,
        /** Lists of lines: all of them, then one for each kind of day. */
        lines?: number[],
    ][];
    /** Number, mode (0 train, 1 tram, 2 bus) and whether only for schools. */
    lines?: [ref: string, mode: number, school: number][];
    lineSets?: number[][];
    /** For each day, its kind. */
    lineDays?: string;
}

/** The timetable of an area pack which has one, by the pack's id. */
export const loadService = _.memoize(
    async (id: string): Promise<ServiceData> => {
        try {
            const response = await fetch(
                publicAreaFile(packById(id)!, "service.json"),
            );
            if (!response.ok) throw new Error(String(response.status));
            return await response.json();
        } catch (error) {
            loadService.cache.delete?.(id);
            throw error;
        }
    },
);

const FILLER = new Set(
    "de des du la le les l d am an der die den op um bei beim".split(" "),
);

const GENERIC = new Set("gare centrale routiere halte cfl".split(" "));

const split = (text: string) =>
    text.split(/[^a-z0-9]+/).filter((word) => word && !FILLER.has(word));

/**
 * "Luxembourg, Hamilius (Tram)" becomes ["hamilius"]. A station's stop is also
 * known by its town: "Dommeldange, Gare" is "Dommeldange" as well.
 */
const namings = (name: string) => {
    const plain = name
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/\(.*?\)/g, " ")
        .replace(/,\s*(stop|quai|q\.)\s*\d+\s*$/, "");
    const comma = plain.lastIndexOf(",");
    const own = split(plain.slice(comma + 1));
    const town = split(plain.slice(0, Math.max(comma, 0)));
    return (
        own.every((word) => GENERIC.has(word)) && town.length
            ? [own, town]
            : [own]
    ).filter((words) => words.length);
};

const pairs = (text: string) =>
    Array.from({ length: text.length - 1 }, (_x, i) => text.slice(i, i + 2));

const compare = (x: string[], y: string[]) => {
    const [s, t] = [x.join(""), y.join("")];
    if (s === t) return 2;
    if (
        x.every((word) => y.includes(word)) ||
        y.every((word) => x.includes(word))
    ) {
        return 1;
    }
    const [p, q] = [pairs(s), pairs(t)];
    const left = [...q];
    const shared = p.filter((pair) => {
        const at = left.indexOf(pair);
        if (at >= 0) left.splice(at, 1);
        return at >= 0;
    }).length;
    return (2 * shared) / (p.length + q.length || 1) >= 0.7 ? 1 : 0;
};

/** 2 for the same name, 1 for a similar one, else 0. */
export const likeness = (a: string, b: string) =>
    Math.max(
        0,
        ...namings(a).flatMap((x) => namings(b).map((y) => compare(x, y))),
    );

/** How far a stop may be, by how alike the names are. */
const REACH = [0, 120, 250];
/** Degrees of a grid cell, wider than the reach. */
const CELL = 0.005;

const metres = (lat: number, lng: number, toLat: number, toLng: number) =>
    Math.hypot((toLng - lng) * Math.cos((lat * Math.PI) / 180), toLat - lat) *
    111_195;

const gridOf = _.memoize((data: ServiceData) => {
    const grid = new Map<string, number[]>();
    data.stops.forEach(([, lat, lng], index) => {
        const key = `${Math.floor(lat / CELL)},${Math.floor(lng / CELL)}`;
        grid.set(key, [...(grid.get(key) ?? []), index]);
    });
    return grid;
});
gridOf.cache = new WeakMap();

/** What was found for a station, as several lists ask for the same ones. */
const foundIn = new WeakMap<ServiceData, WeakMap<StationPlace, number[]>>();

/** Station id to the indexes of its stops in the timetable. */
export const matchStations = (stations: StationPlace[], data: ServiceData) => {
    const grid = gridOf(data);
    const known = foundIn.get(data) ?? new WeakMap<StationPlace, number[]>();
    foundIn.set(data, known);
    return new Map(
        stations.map((station) => {
            const before = known.get(station);
            if (before) return [String(station.properties.id), before] as const;
            const found = (station.stops ?? [station]).flatMap((stop: any) => {
                const [lng, lat] = stop.geometry.coordinates;
                const names = _.compact([
                    stop.properties.name,
                    stop.properties["name:en"],
                    station.properties.name,
                ]) as string[];
                const [row, column] = [lat, lng].map((x) =>
                    Math.floor(x / CELL),
                );
                const near = [-1, 0, 1].flatMap((i) =>
                    [-1, 0, 1].flatMap(
                        (j) => grid.get(`${row + i},${column + j}`) ?? [],
                    ),
                );
                return near.filter((index) => {
                    const [name, toLat, toLng] = data.stops[index];
                    const away = metres(lat, lng, toLat, toLng);
                    // Comparing names is slow, and most are too far anyway
                    if (away > REACH[2]) return false;
                    const alike = Math.max(
                        0,
                        ...names.map((x) => likeness(x, name)),
                    );
                    return alike > 0 && away <= REACH[alike];
                });
            });
            const indexes = _.uniq(found);
            known.set(station, indexes);
            return [String(station.properties.id), indexes] as const;
        }),
    );
};

export type Status = "unknown" | "school" | "none" | "paused" | "few" | "ok";

export interface Info {
    status: Status;
    /** School buses only by the pattern alone. */
    probably?: boolean;
}

export const classify = (
    matches: Map<string, number[]>,
    data: ServiceData,
    day: string,
    from: number,
    to: number,
): Record<string, Info> => {
    const at = data.days.indexOf(day);
    const inHours = (profile: number) => {
        const [count, first, , hours] = data.profiles[profile];
        if (!count) return 0;
        const start = Math.floor(first / 60);
        return _.sum(
            [...hours]
                .filter((_x, i) => start + i >= from && start + i < to)
                .map((digit) => parseInt(digit, 36)),
        );
    };
    const info = (found: number[]): Info => {
        if (at < 0 || !found.length) return { status: "unknown" };
        const stops = found.map((index) => data.stops[index]);
        // A stop without any bus says nothing about the others
        const used = stops.filter(
            ([, , , , usual, own]) =>
                data.profiles[usual][0] > 0 ||
                own.some((x) => data.profiles[x][0] > 0),
        );
        if (used.length && used.every((stop) => stop[3] > 0)) {
            return {
                status: "school",
                probably: used.some((stop) => stop[3] === 2),
            };
        }
        const count = _.sum(
            stops.map(([, , , , , own, pattern]) =>
                inHours(own[parseInt(pattern[at], 36)]),
            ),
        );
        if (count === 0) {
            const paused =
                data.holidays[at] === "1" &&
                stops.some((stop) => !stop[3] && inHours(stop[4]) > 0);
            return { status: paused ? "paused" : "none" };
        }
        return { status: count < to - from ? "few" : "ok" };
    };
    return Object.fromEntries([...matches].map(([id, x]) => [id, info(x)]));
};

export type Group = "school" | "none" | "few";

export const groupOf = (status: Status): Group | null =>
    status === "school" || status === "few"
        ? status
        : status === "none" || status === "paused"
          ? "none"
          : null;

export interface FilterState {
    on: Record<Group, boolean>;
    /** Left out by a switch, so a switch may bring them back. */
    mine: string[];
    /** Kept by hand: no switch leaves them out. */
    keep: string[];
    /** Null for today. */
    day: string | null;
    from: number;
    to: number;
}

export const NO_FILTER: FilterState = {
    on: { school: false, none: false, few: false },
    mine: [],
    keep: [],
    day: null,
    from: 9,
    to: 18,
};

/** What to switch so that the stations follow the switches. */
export const applyFilter = (
    state: FilterState,
    infos: Record<string, Info>,
    disabled: string[],
) => {
    const out = new Set(disabled);
    const keep = new Set(state.keep);
    const wanted = new Set(
        Object.keys(infos).filter((id) => {
            const group = groupOf(infos[id].status);
            return group && state.on[group] && !keep.has(id);
        }),
    );
    // What was left out by hand is never claimed
    const off = [...wanted].filter((id) => !out.has(id));
    const on = state.mine.filter((id) => !wanted.has(id) && out.has(id));
    const mine = _.union(
        state.mine.filter((id) => wanted.has(id)),
        off,
    );
    return { state: { ...state, mine }, on, off };
};

/** The user switched these stations themselves. */
export const byHand = (
    state: FilterState,
    { on = [], off = [] }: { on?: string[]; off?: string[] },
): FilterState => ({
    ...state,
    mine: _.without(state.mine, ...on, ...off),
    keep: _.union(_.without(state.keep, ...off), on),
});

export const serviceFilter = persistentAtom<FilterState>(
    "serviceFilter",
    NO_FILTER,
    { encode: JSON.stringify, decode: JSON.parse },
);

/** The mark of each station, for the list and the map. */
export const serviceNotes = atom<Record<string, string>>({});
