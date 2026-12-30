/** Comparing a map someone sent with your own. Changes nothing by itself. */
import * as turf from "@turf/turf";
import type { MultiPolygon, Polygon } from "geojson";

import { questions } from "@/lib/context";
import type { HiderState } from "@/lib/hider";
import { determineGeoJSON } from "@/maps/api";
import { throwIfAborted } from "@/maps/api/abort";
import {
    type Area,
    combineAreas,
    computeQuestionArea,
    type MapArea,
} from "@/maps/engine";
import { safeUnion } from "@/maps/geo-utils";
import {
    edgeWarning,
    findPinZone,
    findReference,
    type PinZone,
    type Place,
} from "@/maps/reference";
import type { Question, Units } from "@/maps/schema";

import { cleanQuestion, type GameArea, type MapState } from "./mapState";

export type Difference = "type" | "answer" | "location" | "settings";

export interface QuestionPair {
    mine: Question;
    theirs: Question;
}

export interface DifferentPair extends QuestionPair {
    differs: Difference[];
    /** Metres between the pins, when they differ; thermometers: the larger. */
    distance?: number;
    /** Thermometers: metres between each end. */
    ends?: { start: number; end: number };
}

export interface QuestionComparison {
    same: QuestionPair[];
    onlyMine: Question[];
    onlyTheirs: Question[];
    different: DifferentPair[];
}

/** Farther apart than this, pins never belong to one question. */
const MAX_PIN_DISTANCE = 1000;

const IGNORED = new Set([
    "color",
    "colorA",
    "colorB",
    "collapsed",
    "pinHidden",
    "pinLocked",
    "drag",
    "hidden",
    "submittedAt",
    // Filled in while evaluating
    "zoneName",
]);
const ANSWER = new Set([
    "answered",
    "within",
    "warmer",
    "same",
    "lengthComparison",
    "none",
    "hiderCloser",
    "higher",
]);
const LOCATION = new Set(["lat", "lng", "latA", "lngA", "latB", "lngB"]);

const canonical = (value: unknown): string =>
    JSON.stringify(value ?? null, (key, v) => {
        if (IGNORED.has(key)) return undefined;
        return v && typeof v === "object" && !Array.isArray(v)
            ? Object.fromEntries(
                  Object.keys(v)
                      .sort()
                      .map((k) => [k, v[k]]),
              )
            : v;
    });

const metres = (value: number, unit: string) =>
    turf.convertLength(value, unit as turf.Units, "meters");

/** The data with its reach in one unit, to a precision of 10 m. */
const normalized = (question: Question): any => {
    const { radius, unit, ...data } = question.data as any;
    return typeof radius === "number"
        ? { ...data, reach: Math.round(metres(radius, unit) / 10) }
        : question.data;
};

/** What was asked, leaving out where and what the answer was. */
const settingsOf = (question: Question) =>
    canonical(
        Object.fromEntries(
            Object.entries(normalized(question)).filter(
                ([field]) =>
                    !ANSWER.has(field) &&
                    !LOCATION.has(field) &&
                    !(question.id === "tentacles" && field === "location"),
            ),
        ),
    );

const between = (lat: number, lng: number, lat2: number, lng2: number) =>
    turf.distance([lng, lat], [lng2, lat2], { units: "meters" });

function pinDistance(mine: Question, theirs: Question) {
    const a = mine.data as any;
    const b = theirs.data as any;
    if (mine.id !== "thermometer") {
        return { distance: between(a.lat, a.lng, b.lat, b.lng) };
    }
    const ends = {
        start: between(a.latA, a.lngA, b.latA, b.lngA),
        end: between(a.latB, a.lngB, b.latB, b.lngB),
    };
    return { distance: Math.max(ends.start, ends.end), ends };
}

/** How far apart two pins of the same question can be. */
function pairLimit(mine: Question, theirs: Question) {
    const a = mine.data as any;
    const b = theirs.data as any;
    if (mine.id === "thermometer") {
        const length = Math.min(
            between(a.latA, a.lngA, a.latB, a.lngB),
            between(b.latA, b.lngA, b.latB, b.lngB),
        );
        return Math.min(MAX_PIN_DISTANCE, length / 2);
    }
    if (mine.id === "radius" || mine.id === "tentacles") {
        return Math.min(MAX_PIN_DISTANCE, metres(a.radius, a.unit) / 2);
    }
    return MAX_PIN_DISTANCE;
}

/** The tentacle answer: which place, not what else is known about it. */
const picked = (location: any) =>
    location
        ? [location.properties?.name, location.geometry?.coordinates]
        : location;

function differences(mine: Question, theirs: Question): Difference[] {
    if (mine.id !== theirs.id) return ["type"];
    const a = normalized(mine);
    const b = normalized(theirs);
    const found = new Set<Difference>();
    const open = a.answered === false && b.answered === false;

    for (const field of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (IGNORED.has(field)) continue;
        const answer =
            ANSWER.has(field) ||
            (mine.id === "tentacles" && field === "location");
        if (answer && open) continue;
        const value = (data: any) =>
            mine.id === "tentacles" && field === "location"
                ? picked(data[field])
                : data[field];
        if (canonical(value(a)) === canonical(value(b))) continue;
        found.add(
            answer ? "answer" : LOCATION.has(field) ? "location" : "settings",
        );
    }
    return [...found];
}

export function compareQuestions(
    mine: Question[],
    theirs: Question[],
): QuestionComparison {
    const result: QuestionComparison = {
        same: [],
        onlyMine: [],
        onlyTheirs: [],
        different: [],
    };
    const left = new Set(theirs);
    const unmatched: Question[] = [];

    for (const question of mine) {
        const other = [...left].find((q) => q.key === question.key);
        if (!other) {
            unmatched.push(question);
            continue;
        }
        left.delete(other);
        const differs = differences(question, other);
        const pair = { mine: question, theirs: other };
        if (differs.length) {
            result.different.push({
                ...pair,
                differs,
                ...(differs.includes("location") &&
                    pinDistance(question, other)),
            });
        } else result.same.push(pair);
    }
    const moved: Question[] = [];
    for (const question of unmatched) {
        const other = [...left].find(
            (q) => differences(question, q).length === 0,
        );
        if (other) {
            left.delete(other);
            result.same.push({ mine: question, theirs: other });
        } else moved.push(question);
    }

    // The same question entered on both phones, with pins a little apart
    const candidates = moved
        .flatMap((question) =>
            [...left]
                .filter(
                    (other) =>
                        other.id === question.id &&
                        settingsOf(other) === settingsOf(question),
                )
                .map((other) => ({
                    mine: question,
                    theirs: other,
                    ...pinDistance(question, other),
                }))
                .filter((x) => x.distance <= pairLimit(x.mine, x.theirs)),
        )
        .sort((a, b) => a.distance - b.distance);
    const paired = new Set<Question>();
    for (const pair of candidates) {
        if (paired.has(pair.mine) || !left.has(pair.theirs)) continue;
        paired.add(pair.mine);
        left.delete(pair.theirs);
        result.different.push({
            ...pair,
            differs: differences(pair.mine, pair.theirs),
        });
    }
    result.onlyMine = moved.filter((q) => !paired.has(q));
    result.onlyTheirs = [...left];
    return result;
}

/**
 * Adds their question to my map, or replaces mine with the same key. With `key`
 * of my own question, that one is replaced and keeps its key, place in the list
 * and pin colour.
 */
export function copyQuestion(theirs: Question, key = theirs.key) {
    const copy = { ...cleanQuestion(theirs), key } as Question;
    const current = questions.get();
    const index = current.findIndex((q) => q.key === key);
    const mine = current[index]?.data as any;
    Object.assign(copy.data, {
        collapsed: mine?.collapsed ?? false,
        hidden: mine?.hidden ?? false,
        ...(mine?.pinHidden && { pinHidden: true }),
        drag: mine?.drag ?? copy.data.drag,
    });
    if (key !== theirs.key && mine) {
        const colors = ["color", "colorA", "colorB"].filter((c) => c in mine);
        for (const color of colors) (copy.data as any)[color] = mine[color];
    }
    questions.set(
        index === -1
            ? [...current, copy]
            : current.map((q, i) => (i === index ? copy : q)),
    );
}

/**
 * What a hider's phone may put into a map link. A question the hider only
 * placed, never asked nor answered, starts at their own location, and saved
 * presets may hold places of theirs; both stay on the phone.
 */
export const mapForSharing = (state: MapState, hider: HiderState): MapState =>
    !hider.enabled
        ? state
        : {
              ...state,
              presets: [],
              questions: state.questions.filter(
                  ({ key, data }) =>
                      data.answered !== false ||
                      (data as { submittedAt?: number }).submittedAt !==
                          undefined ||
                      hider.sent[key] !== undefined,
              ),
          };

const areaId = (area: GameArea) =>
    canonical(
        area.polygon
            ? area.polygon.features.map((f) => f.geometry)
            : [
                  { location: area.location, added: true },
                  ...area.additionalLocations,
              ].map((x) => [
                  x.location!.properties.osm_type,
                  x.location!.properties.osm_id,
                  x.added,
              ]),
    );

/** Like `determineMapBoundaries`, for any game area instead of the stores. */
export async function loadBoundary(
    area: GameArea,
    signal?: AbortSignal,
): Promise<MapArea> {
    if (area.polygon) return area.polygon;
    const parts = await Promise.all(
        [
            { location: area.location!, added: true },
            ...area.additionalLocations,
        ].map(async ({ location, added }) => ({
            added,
            data: await determineGeoJSON(
                location.properties.osm_id.toString(),
                location.properties.osm_type,
                { signal },
            ),
        })),
    );
    let result: any = safeUnion(
        turf.featureCollection(
            parts.filter((x) => x.added).flatMap((x) => x.data.features),
        ) as any,
    );
    const removed = parts.filter((x) => !x.added);
    if (removed.length) {
        result = turf.difference(
            turf.featureCollection([
                result,
                ...removed.flatMap((x) => x.data.features),
            ]),
        );
    }
    const collection = turf.featureCollection<Polygon | MultiPolygon>([result]);
    if (turf.coordAll(collection).length > 10000) {
        turf.simplify(collection, {
            tolerance: 0.0005,
            highQuality: true,
            mutate: true,
        });
    }
    return turf.combine(collection) as unknown as MapArea;
}

export interface AreaComparison {
    /** Remaining area of each map; null when nothing is left. */
    mine: Area | null;
    theirs: Area | null;
    both: Area | null;
    onlyMine: Area | null;
    onlyTheirs: Area | null;
    /** Fractions (0 to 1) of the two remaining areas taken together. */
    share: { both: number; onlyMine: number; onlyTheirs: number };
    /** Remaining fraction (0 to 1) of each map's own game area. */
    remaining: { mine: number; theirs: number };
    gameAreaDiffers: boolean;
    /**
     * True when the game areas differ and their matching or measuring
     * questions may have been evaluated using places from my area.
     */
    approximate: boolean;
    /** My game area and what each of my questions leaves of it. */
    mapData: MapArea;
    questionAreas: (Area | null)[];
}

const size = (area: Area | MapArea | null) => (area ? turf.area(area) : 0);

async function remainingArea(
    state: MapState,
    mapData: MapArea,
    signal?: AbortSignal,
) {
    const areas: (Area | null)[] = [];
    // One after another, so that they share whatever the first one loads.
    for (const question of state.questions) {
        areas.push(await computeQuestionArea(question, mapData, signal));
    }
    return { areas, remaining: combineAreas(mapData, areas) };
}

export async function compareAreas(
    mine: MapState,
    theirs: MapState,
    signal?: AbortSignal,
    { load = loadBoundary }: { load?: typeof loadBoundary } = {},
): Promise<AreaComparison> {
    throwIfAborted(signal);
    const gameAreaDiffers = areaId(mine.area) !== areaId(theirs.area);
    const myMap = await load(mine.area, signal);
    const theirMap = gameAreaDiffers ? await load(theirs.area, signal) : myMap;

    const { areas: questionAreas, remaining: a } = await remainingArea(
        mine,
        myMap,
        signal,
    );
    const b = (await remainingArea(theirs, theirMap, signal)).remaining;
    throwIfAborted(signal);

    const pair = () => turf.featureCollection([a!, b!]);
    const both = a && b ? turf.intersect(pair()) : null;
    const onlyMine = a && b ? turf.difference(pair()) : a;
    const onlyTheirs =
        a && b ? turf.difference(turf.featureCollection([b, a])) : b;

    const sizes = [size(both), size(onlyMine), size(onlyTheirs)];
    const total = sizes[0] + sizes[1] + sizes[2] || 1;

    return {
        mine: a,
        theirs: b,
        both,
        onlyMine,
        onlyTheirs,
        share: {
            both: sizes[0] / total,
            onlyMine: sizes[1] / total,
            onlyTheirs: sizes[2] / total,
        },
        remaining: {
            mine: size(a) / (size(myMap) || 1),
            theirs: size(b) / (size(theirMap) || 1),
        },
        gameAreaDiffers,
        approximate:
            gameAreaDiffers &&
            theirs.questions.some(
                (q) => q.id === "matching" || q.id === "measuring",
            ),
        mapData: myMap,
        questionAreas,
    };
}

export interface Effect {
    /** Too little to matter: nothing at all, or under 0.1% of the game area. */
    size: "none" | "small" | "real";
    /** Remaining fraction (0 to 1) of my game area, now and with theirs. */
    before: number;
    after: number;
    /** Square metres of my remaining area lost and gained. */
    lost: number;
    gained: number;
    removed: Area | null;
    added: Area | null;
}

/** Smaller leftovers than this come from rounding in the geometry. */
const NOISE_M2 = 100;

const minus = (a: Area | null, b: Area | null): Area | null =>
    a && b ? turf.difference(turf.featureCollection([a, b])) : a;

/**
 * What happens to my remaining area when only this question of mine is
 * replaced by theirs. `mine` are the questions `base` was worked out from.
 */
export async function pairEffect(
    base: AreaComparison,
    mine: Question[],
    pair: QuestionPair,
    signal?: AbortSignal,
): Promise<Effect> {
    const index = mine.findIndex((q) => q.key === pair.mine.key);
    const theirs = structuredClone(pair.theirs);
    theirs.data.hidden = pair.mine.data.hidden;
    const areas = [...base.questionAreas];
    areas[index] = await computeQuestionArea(theirs, base.mapData, signal);
    const next = combineAreas(base.mapData, areas);

    const removed = minus(base.mine, next);
    const added = minus(next, base.mine);
    const lost = size(removed);
    const gained = size(added);
    const whole = size(base.mapData) || 1;
    const changed = lost + gained;
    return {
        size:
            changed < NOISE_M2
                ? "none"
                : changed < whole * 0.001
                  ? "small"
                  : "real",
        before: size(base.mine) / whole,
        after: size(next) / whole,
        lost,
        gained,
        removed: lost < NOISE_M2 ? null : removed,
        added: gained < NOISE_M2 ? null : added,
    };
}

/** Whether the two pins of a pair are about the same thing. */
export type ZoneCheck =
    /** They are not; `change` says what each map takes. */
    | { status: "flip"; change: string; mine: PinZone; theirs: PinZone }
    | {
          status: "same";
          /** A pin is close to where it would change. */
          warning: string | null;
          /** Measuring: the pins measure from different places. */
          note: string | null;
      }
    | { status: "unchecked" };

const names = (places: Place[]) => places.map((x) => x.name).join(", ");

const without = (from: PinZone, other: PinZone) => {
    const ids = new Set(other.members!.map((x) => x.id));
    return from.members!.filter((x) => !ids.has(x.id));
};

/** The places within reach which only one of the two maps has. */
export const reachDifference = (mine: PinZone, theirs: PinZone) => ({
    mine: without(mine, theirs),
    theirs: without(theirs, mine),
});

const changeText = (mine: PinZone, theirs: PinZone) => {
    if (!mine.members) return `Yours: ${mine.name}. Theirs: ${theirs.name}.`;
    const only = reachDifference(mine, theirs);
    return [
        only.mine.length > 0 && `Only yours reaches ${names(only.mine)}.`,
        only.theirs.length > 0 && `Only theirs reaches ${names(only.theirs)}.`,
    ]
        .filter(Boolean)
        .join(" ");
};

export async function checkZones(
    { mine, theirs }: QuestionPair,
    unit: Units,
    signal?: AbortSignal,
): Promise<ZoneCheck> {
    const same: ZoneCheck = { status: "same", warning: null, note: null };
    // Two different questions can't flip into each other
    if (mine.id !== theirs.id) return same;
    try {
        if (mine.id === "measuring") {
            const [a, b] = await Promise.all(
                [mine, theirs].map((q) => findReference(q, { signal })),
            );
            return a && b && a.name !== b.name
                ? { ...same, note: `Yours: ${a.name}. Theirs: ${b.name}.` }
                : same;
        }
        const a = await findPinZone(mine, { signal });
        const b = await findPinZone(theirs, { signal });
        if (!a || !b) return same;
        if (a.id !== b.id) {
            const change = changeText(a, b);
            return { status: "flip", change, mine: a, theirs: b };
        }
        const closest = a.margin <= b.margin ? a : b;
        return { ...same, warning: edgeWarning(closest, unit) };
    } catch {
        throwIfAborted(signal);
        // Measuring changes smoothly, so nothing can be missed there
        return mine.id === "measuring" ? same : { status: "unchecked" };
    }
}

/** Identifies what a check was made for, so that an old one isn't shown. */
export const checkedFor = ({ mine, theirs }: QuestionPair) =>
    canonical([mine.data, theirs.data]);

/** The pairs known not to change a zone, which may be taken in one go. */
export const withoutZoneChange = (
    pairs: DifferentPair[],
    checks: Record<number, { for: string; check: ZoneCheck }>,
) =>
    pairs.filter((pair) => {
        const entry = checks[pair.mine.key];
        return entry?.for === checkedFor(pair) && entry.check.status === "same";
    });

/** An answer to draw for a question which has none yet: what a yes leaves. */
const ASSUMED: Partial<Record<Question["id"], Record<string, unknown>>> = {
    radius: { within: true },
    thermometer: { warmer: true },
    matching: { same: true },
    measuring: { hiderCloser: true },
    weather: { higher: true },
};

/** What this one question leaves of the game area, for a small picture. */
export function pictureArea(
    question: Question,
    mapData: MapArea,
    signal?: AbortSignal,
): Promise<Area | null> {
    const copy = structuredClone(question);
    copy.data.hidden = false;
    if (copy.data.answered === false && ASSUMED[copy.id]) {
        Object.assign(copy.data, ASSUMED[copy.id], { answered: true });
    }
    return computeQuestionArea(copy, mapData, signal);
}
