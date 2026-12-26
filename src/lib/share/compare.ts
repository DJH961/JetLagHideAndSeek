/** Comparing a map someone sent with your own. Changes nothing by itself. */
import * as turf from "@turf/turf";
import type { MultiPolygon, Polygon } from "geojson";

import { questions } from "@/lib/context";
import { determineGeoJSON } from "@/maps/api";
import { throwIfAborted } from "@/maps/api/abort";
import {
    type Area,
    combineAreas,
    computeQuestionArea,
    type MapArea,
} from "@/maps/engine";
import { safeUnion } from "@/maps/geo-utils";
import type { Question } from "@/maps/schema";

import { cleanQuestion, type GameArea, type MapState } from "./mapState";

export type Difference = "type" | "answer" | "location" | "settings";

export interface QuestionPair {
    mine: Question;
    theirs: Question;
}

export interface QuestionComparison {
    same: QuestionPair[];
    onlyMine: Question[];
    onlyTheirs: Question[];
    different: (QuestionPair & { differs: Difference[] })[];
}

const IGNORED = new Set([
    "color",
    "colorA",
    "colorB",
    "collapsed",
    "drag",
    "hidden",
    // Filled in while evaluating
    "zoneName",
]);
const ANSWER = new Set([
    "answered",
    "within",
    "warmer",
    "same",
    "lengthComparison",
    "hiderCloser",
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

/** The tentacle answer: which place, not what else is known about it. */
const picked = (location: any) =>
    location
        ? [location.properties?.name, location.geometry?.coordinates]
        : location;

function differences(mine: Question, theirs: Question): Difference[] {
    if (mine.id !== theirs.id) return ["type"];
    const a = mine.data as any;
    const b = theirs.data as any;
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
        if (differs.length) result.different.push({ ...pair, differs });
        else result.same.push(pair);
    }
    for (const question of unmatched) {
        const other = [...left].find(
            (q) => differences(question, q).length === 0,
        );
        if (other) {
            left.delete(other);
            result.same.push({ mine: question, theirs: other });
        } else result.onlyMine.push(question);
    }
    result.onlyTheirs = [...left];
    return result;
}

/** Adds their question to my map, or replaces mine with the same key. */
export function copyQuestion(theirs: Question) {
    const copy = cleanQuestion(theirs);
    const current = questions.get();
    const index = current.findIndex((q) => q.key === copy.key);
    const mine = current[index]?.data as any;
    Object.assign(copy.data, {
        collapsed: mine?.collapsed ?? false,
        hidden: mine?.hidden ?? false,
        drag: mine?.drag ?? copy.data.drag,
    });
    questions.set(
        index === -1
            ? [...current, copy]
            : current.map((q, i) => (i === index ? copy : q)),
    );
}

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
    return combineAreas(mapData, areas);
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

    const a = await remainingArea(mine, myMap, signal);
    const b = await remainingArea(theirs, theirMap, signal);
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
    };
}
