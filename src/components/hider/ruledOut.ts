/**
 * The stations no longer possible, by the question which first ruled them out:
 * the whole zone, or only the station's own place while part of the zone is
 * still open. Worked out apart from the list itself, only while it is shown.
 */
import * as turf from "@turf/turf";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import _ from "lodash";

import { hidingRadiusUnits, mapGeoJSON, questions } from "@/lib/context";
import { houseRules } from "@/lib/game/ledger";
import { nextTask } from "@/lib/nextTask";
import { numbersOf, orderOf } from "@/lib/numbering";
import { zoneRadius } from "@/lib/zoneRadius";
import { affectsArea } from "@/maps/answers";
import type { StationCircle, StationPlace } from "@/maps/api";
import { type Area, computeQuestionArea, type MapArea } from "@/maps/engine";
import { allStops, safeUnion } from "@/maps/geo-utils";
import { hasFixedBasis } from "@/maps/hiderAnswer";
import type { Question } from "@/maps/schema";
import { loadStations } from "@/maps/stations";

import {
    type AnyQuestion,
    filterZones,
    fitsAt,
    isSkipped,
    SLICE_MS,
    spotRule,
} from "./zones";

export type RuledOutStation = {
    place: StationPlace;
    /** Ruled out the station's place before `question` took the whole zone. */
    earlier?: Question;
};
export type RuledOutGroup = {
    question: Question;
    stations: RuledOutStation[];
};
export type RuledOut = {
    /** Part of the zone is still open: maybe ruled out too early. */
    byLocation: RuledOutGroup[];
    fully: RuledOutGroup[];
};

/** Less than this is left over from rounding, not a place to hide. */
const SLIVER_M2 = 100;
/** Farther than this from the edge an answer is never a close call. */
const CLOSE_KM = 2;

type Shape = Feature<Polygon | MultiPolygon>;

/**
 * What of an area is in the box around a zone. An area can have thousands of
 * corners, of which few are near.
 */
const partsNear = (area: Shape, zone: Shape) => {
    const near = turf.bboxClip(area, turf.bbox(zone)) as Shape;
    const { geometry } = near;
    return (
        geometry.type === "Polygon"
            ? [geometry.coordinates]
            : geometry.coordinates
    ).filter((rings) => rings[0]?.length > 3);
};

/** Whether part of a zone is in an area. */
const isLeft = (zone: Shape, area: Shape | null) => {
    if (!area) return false;
    if (turf.booleanPointInPolygon(turf.centroid(zone), area)) return true;
    const polygons = partsNear(area, zone);
    if (polygons.length === 0) return false;
    const left = turf.intersect(
        turf.featureCollection<Polygon | MultiPolygon>([
            zone,
            turf.multiPolygon(polygons),
        ]),
    );
    return !!left && turf.area(left) > SLIVER_M2;
};

/** `circles` are the stations still possible, as `computeZones` found them. */
export const findRuledOut = async (
    circles: StationCircle[],
    signal: AbortSignal,
): Promise<RuledOut> => {
    const none: RuledOut = { byLocation: [], fully: [] };
    const list = questions.get();
    const order = orderOf(
        list.map(({ key, data }) => ({
            key,
            at: (data as { submittedAt?: number }).submittedAt ?? 0,
        })),
        numbersOf(list),
    );
    const asked = _.sortBy(
        (list as AnyQuestion[]).filter((x) => !isSkipped(x)),
        (x) => order.get(x.key),
    );
    const game = mapGeoJSON.get() as MapArea | null;
    const whole = game && (safeUnion(game) as Shape);
    if (asked.length === 0 || !game || !whole) return none;

    const radius = zoneRadius.get();
    const unit = hidingRadiusUnits.get();
    const zoneCounts = houseRules.get().edge === "zone";
    const places = await loadStations(signal);
    signal.throwIfAborted();
    const possible = new Set(circles.map((x) => x.properties.properties.id));

    let start = Date.now();
    const breathe = async () => {
        if (Date.now() - start > SLICE_MS) {
            await nextTask();
            start = Date.now();
        }
        signal.throwIfAborted();
    };

    // Of each location still in the game before the first question
    const out: {
        place: StationPlace;
        stops: { circle: StationCircle; zone: Shape; onMap: boolean }[];
    }[] = [];
    for (const place of places) {
        if (possible.has(place.properties.id)) continue;
        await breathe();
        const stops = allStops([place]).flatMap((stop) => {
            const circle: StationCircle = turf.circle(
                turf.getCoord(stop),
                radius,
                { steps: 32, units: unit, properties: stop },
            );
            const inside = turf.booleanWithin(circle, whole);
            const zone: Shape | null = inside
                ? circle
                : turf.intersect(
                      turf.featureCollection<Polygon | MultiPolygon>([
                          circle,
                          whole,
                      ]),
                  );
            if (!zone) return [];
            // Then no question can take the part of the zone off the map
            const onMap = !zoneCounts || inside;
            return [{ circle, zone, onMap }];
        });
        if (stops.length > 0) out.push({ place, stops });
    }
    if (out.length === 0) return none;

    /** What each question leaves of the map, and what all so far do. */
    const areas: (Area | null | undefined)[] = [];
    const together: (Shape | null)[] = [];
    /** For questions which do not change the map: the locations against it. */
    const against: (Set<StationPlace> | undefined)[] = [];
    const every = allStops(places).map(
        (stop) => ({ properties: stop }) as StationCircle,
    );
    for (const question of asked) {
        const before = together.length ? together[together.length - 1] : whole;
        let area: Area | null | undefined;
        let wrong: Set<StationPlace> | undefined;
        let after = before;
        try {
            if (affectsArea(question)) {
                area = await computeQuestionArea(question, game, signal);
                after =
                    before && area
                        ? turf.intersect(
                              turf.featureCollection<Polygon | MultiPolygon>([
                                  before,
                                  area,
                              ]),
                          )
                        : null;
            } else {
                // All locations, so that places are loaded once per question
                const fit = await filterZones(
                    question,
                    every,
                    places,
                    () => false,
                    radius,
                    unit,
                    signal,
                    () => {},
                );
                const fitting = new Set(fit.map((x) => x.properties));
                wrong = new Set(
                    every
                        .map((x) => x.properties)
                        .filter((x) => !fitting.has(x)),
                );
            }
        } catch {
            // The list itself says which question could not be applied
            signal.throwIfAborted();
        }
        areas.push(area);
        together.push(after);
        against.push(wrong);
        await breathe();
    }

    const rules = asked.map((x) => spotRule(x, radius, unit));

    /** Whether a question's answer is wrong for the place of a station. */
    const contradicts = async (i: number, stop: StationPlace) => {
        if (against[i]) return against[i].has(stop);
        const area = areas[i];
        if (area === undefined) return false;
        if (area && turf.booleanPointInPolygon(stop, area)) return false;
        const unsure =
            !turf.booleanPointInPolygon(stop, whole) ||
            (area &&
                partsNear(
                    area,
                    turf.circle(stop, CLOSE_KM, {
                        steps: 8,
                        units: "kilometers",
                    }),
                ).length > 0);
        return !(
            unsure && (await fitsAt(asked[i], stop, radius, unit, signal))
        );
    };

    const firstByPlace = async (
        stop: StationPlace,
        counts: (i: number) => boolean,
    ) => {
        for (let i = 0; i < asked.length; i++) {
            if (counts(i) && (await contradicts(i, stop))) return i;
        }
        return Infinity;
    };

    /** The question after which nothing of the zone was left. */
    const firstFully = (zone: Shape, stop: StationPlace, onMap: boolean) => {
        // Where in the zone the hiders are does not matter for these
        const named = asked.findIndex(
            (x, i) => hasFixedBasis(x) && against[i]?.has(stop),
        );
        const byName = named < 0 ? Infinity : named;
        const last = asked.length - 1;
        if (!onMap || isLeft(zone, together[last])) return byName;
        // Once gone it stays gone, so halving finds the first
        let [from, to] = [0, last];
        while (from < to) {
            const middle = (from + to) >> 1;
            if (isLeft(zone, together[middle])) from = middle + 1;
            else to = middle;
        }
        return Math.min(byName, from);
    };

    const groups = {
        byLocation: new Map<number, RuledOutStation[]>(),
        fully: new Map<number, RuledOutStation[]>(),
    };
    for (const { place, stops } of out) {
        const { id } = place.properties;
        const locations = stops.map((x) => x.circle.properties);
        // The last location to go decides
        let whenPlace = -1;
        let whenFully = -1;
        for (const { circle, zone, onMap } of stops) {
            await breathe();
            const stop = circle.properties;
            const fully = firstFully(zone, stop, onMap);
            let byPlace = await firstByPlace(
                stop,
                (i) => !rules[i](id, locations),
            );
            if (byPlace === Infinity && fully === Infinity) {
                // Answers which may have been given from the hiders' spot
                byPlace = await firstByPlace(stop, () => true);
            }
            whenFully = Math.max(whenFully, fully);
            whenPlace = Math.max(whenPlace, Math.min(byPlace, fully));
        }
        const isFully = whenFully < Infinity;
        const when = isFully ? whenFully : whenPlace;
        if (when === Infinity) continue;
        const group = groups[isFully ? "fully" : "byLocation"];
        group.set(when, [
            ...(group.get(when) ?? []),
            {
                place,
                earlier:
                    isFully && whenPlace < whenFully
                        ? asked[whenPlace]
                        : undefined,
            },
        ]);
    }
    const inOrder = (found: Map<number, RuledOutStation[]>) =>
        _.sortBy([...found], ([i]) => i).map(([i, stations]) => ({
            question: asked[i],
            stations,
        }));
    return {
        byLocation: inOrder(groups.byLocation),
        fully: inOrder(groups.fully),
    };
};
