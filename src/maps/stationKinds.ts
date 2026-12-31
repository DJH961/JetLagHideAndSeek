/**
 * The kinds of stations to choose from, each apart from the others: on the map
 * a metro station is also a "train station" unless that is left out.
 */
export type StationKind =
    | "train"
    | "metro"
    | "lightRail"
    | "tram"
    | "bus"
    | "ferry"
    | "funicular"
    | "cableCar";

const STATION = "[railway=station]";
const HALT = "[railway=halt]";
const NO_METRO = "[subway!=yes]";
const NO_LIGHT_RAIL = "[light_rail!=yes]";

const FILTERS: Record<StationKind, string[]> = {
    train: [
        STATION + NO_METRO + NO_LIGHT_RAIL,
        HALT + NO_METRO + NO_LIGHT_RAIL,
    ],
    metro: [`${STATION}[subway=yes]`],
    lightRail: [`${STATION}[light_rail=yes]`, `${HALT}[light_rail=yes]`],
    tram: ["[railway=tram_stop]"],
    bus: ["[highway=bus_stop]"],
    ferry: [
        "[amenity=ferry_terminal]",
        "[public_transport=platform][platform=ferry]",
    ],
    funicular: ["[railway=funicular]"],
    cableCar: ["[aerialway=station]"],
};

export const STATION_KINDS = Object.keys(FILTERS) as StationKind[];

const RAIL: StationKind[] = ["train", "metro", "lightRail"];
/** All three kinds of rail; short, and what ready-made data is made for. */
const ALL_RAIL = [STATION, HALT];

/** What the filters of older games find. */
const WIDER: Record<string, StationKind[]> = {
    [STATION]: RAIL,
    [HALT]: ["train", "lightRail"],
    [STATION + NO_METRO]: ["train", "lightRail"],
};

/** Single stop points along the track, hardly ever wanted. */
export const STOP_POINTS = "[railway=stop]";

const kindsOf = (filter: string) =>
    WIDER[filter] ??
    STATION_KINDS.filter((kind) => FILTERS[kind].includes(filter));

/** The kinds which these filters find. */
export const kindsOn = (filters: string[]) => new Set(filters.flatMap(kindsOf));

const TRAIN_HALT = HALT + NO_METRO + NO_LIGHT_RAIL;

/** Small train stops, "halts" on the map; those of light rail go with it. */
export const hasSmallStops = (filters: string[]) =>
    filters.includes(HALT) || filters.includes(TRAIN_HALT);

export const switchSmallStops = (filters: string[], on: boolean) => {
    const others = filters.filter((x) => x !== HALT && x !== TRAIN_HALT);
    if (!on) return others;
    return [...others, others.includes(STATION) ? HALT : TRAIN_HALT];
};

/** With a kind added or taken away; filters of other kinds stay as they are. */
export const switchKind = (
    filters: string[],
    kind: StationKind,
    on: boolean,
): string[] => {
    const isRail = RAIL.includes(kind);
    const kinds = kindsOn(filters);
    if (on) kinds.add(kind);
    else kinds.delete(kind);
    const others = filters.filter(
        (x) =>
            !kindsOf(x).some((y) => (isRail ? RAIL.includes(y) : y === kind)),
    );
    if (!isRail) return on ? [...others, ...FILTERS[kind]] : others;
    const rail = RAIL.filter((x) => kinds.has(x));
    const next = [
        ...(rail.length === RAIL.length
            ? ALL_RAIL
            : rail.flatMap((x) => FILTERS[x])),
        ...others,
    ];
    // They were left out, and another kind does not bring them back
    const without =
        kind !== "train" && kinds.has("train") && !hasSmallStops(filters);
    return without ? switchSmallStops(next, false) : next;
};

const matches = (tags: Record<string, any>, filter: string) =>
    [...filter.matchAll(/\[([\w:]+)(!?=)([\w:]+)\]/g)].every(
        ([, key, is, value]) => (tags[key] === value) === (is === "="),
    );

/** Whether a stop with these tags is one of this kind. */
export const isKind = (tags: Record<string, any>, kind: StationKind) =>
    FILTERS[kind].some((filter) => matches(tags, filter));

/** A small train stop, which counts apart from the other train stations. */
export const isSmallStop = (tags: Record<string, any>) =>
    matches(tags, TRAIN_HALT);
