/**
 * What if: answers tried on drafts, one on top of the other. Each draft builds
 * on what the ones tried before it leave. All of it stays on this phone and is
 * never put on a question; `triedAnswers` holds nothing but the choices.
 */
import * as turf from "@turf/turf";
import { atom } from "nanostores";

import { stopsFitting } from "@/components/hider/zones";
import {
    disabledStations,
    disregardedStations,
    hidingRadiusUnits,
    trainStations,
} from "@/lib/context";
import type { Overlay } from "@/lib/mapOverlays";
import { nextTask } from "@/lib/nextTask";
import type { Pattern } from "@/lib/questionStyle";
import {
    previewBasis,
    type SearchResult,
    stationSearch,
    zoneAnswers,
} from "@/lib/searchStation";
import { type Assumption, planned } from "@/lib/share/manualAnswers";
import { zoneRadius } from "@/lib/zoneRadius";
import { affectsArea, answerChoices } from "@/maps/answers";
import type { StationCircle, StationPlace } from "@/maps/api";
import {
    type Area,
    combineSoftly,
    computeQuestionArea,
    type MapArea,
    without,
} from "@/maps/engine";
import { allStops } from "@/maps/geo-utils";
import type { Question } from "@/maps/schema";

/** The question as if it was answered; null when it has no such answer. */
const answeredAs = async (
    { question, answerId }: Assumption,
    signal: AbortSignal,
) => {
    const asked = planned(question);
    const choice = (await answerChoices(asked, signal)).find(
        (x) => x.id === answerId,
    );
    return (
        choice && {
            choice,
            question: {
                ...asked,
                data: { ...asked.data, ...choice.patch, hidden: false },
            } as Question,
        }
    );
};

/** Steps with nothing to say, such as a place which is gone, are left out. */
export interface AssumedStep {
    key: number;
    answerId: string;
    label: string;
    /** As if answered. */
    question: Question;
    /** What it takes away; null when no ground. */
    cut: Area | null;
    /** What is left after it. */
    left: Area | null;
}

/** One assumption after the other, from what the real answers leave. */
export const assumeAll = async (
    list: Assumption[],
    start: Area | null,
    mapData: MapArea,
    /** In the endgame: the zone instead of the map. */
    zone: SearchResult | null,
    signal: AbortSignal,
): Promise<AssumedStep[]> => {
    const steps: AssumedStep[] = [];
    let left = start;
    for (const assumption of list) {
        let step;
        let next = left;
        try {
            step = await answeredAs(assumption, signal);
            if (!step) continue;
            if (left && zone) {
                const radius = zoneRadius.get();
                const unit = hidingRadiusUnits.get();
                const answer = (
                    await zoneAnswers(
                        step.question,
                        { ...zone, remaining: left },
                        {
                            basis: previewBasis(
                                step.question,
                                zone.place,
                                stationSearch.get()?.basis ?? {},
                                radius,
                                unit,
                            ),
                            radius,
                            unit,
                            mapData,
                        },
                        signal,
                    )
                ).find((x) => x.id === assumption.answerId);
                // About the station it cuts no ground
                if (answer?.fits === undefined) next = answer?.area ?? null;
                else if (!answer.fits) next = null;
            } else if (left && affectsArea(step.question)) {
                const area = await computeQuestionArea(
                    step.question,
                    mapData,
                    signal,
                );
                next =
                    area &&
                    (await combineSoftly(mapData, [left, area], signal));
            }
        } catch (error) {
            // What fails to load restricts nothing
            signal.throwIfAborted();
            console.log(error);
            continue;
        }
        await nextTask();
        signal.throwIfAborted();
        steps.push({
            key: assumption.question.key,
            answerId: assumption.answerId,
            label: step.choice.label,
            question: step.question,
            cut:
                next === left || !left
                    ? null
                    : next
                      ? await without(left, next, signal)
                      : left,
            left: next,
        });
        left = next;
    }
    return steps;
};

/* Stations */

/** Longest stretch of work before letting the page react again. */
const SLICE = 30;
export const slicer = (signal: AbortSignal) => {
    let start = Date.now();
    return async () => {
        if (Date.now() - start >= SLICE) {
            await nextTask();
            start = Date.now();
        }
        signal.throwIfAborted();
    };
};

/** Stations which don't count: not in the game, or ruled out by the seekers. */
export const leftOut = () => [
    ...disabledStations.get(),
    ...disregardedStations.get(),
];

/** Those still possible by the real answers. */
export const stationsLeft = (): StationCircle[] => {
    const out = new Set(leftOut());
    return trainStations
        .get()
        .filter((zone) => !out.has(zone.properties?.properties?.id));
};

/** Those which fit answers that rule out stations but no ground. */
export const fittingStations = async (
    zones: StationCircle[],
    answered: Question[],
    signal: AbortSignal,
) => {
    let left = zones;
    for (const question of answered) {
        if (affectsArea(question) || !left.length) continue;
        try {
            const stops = new Set(
                await stopsFitting(
                    question,
                    allStops(left.map((x) => x.properties)),
                    signal,
                ),
            );
            left = left.filter((zone) =>
                allStops([zone.properties]).some((stop) => stops.has(stop)),
            );
        } catch (error) {
            signal.throwIfAborted();
            console.log(error);
        }
    }
    return left;
};

/** Seekers this close to the zone may get an answer from the spot. */
const NEAR_M = 200;

const askedFrom = (question: Question) => {
    const data = question.data as any;
    return question.id === "thermometer"
        ? [data.lngB, data.latB]
        : [data.lng, data.lat];
};

/**
 * The stations left in an area. Answers are about the station itself, unless
 * the seekers ask from its zone: then any part of the zone will do.
 */
export const stationsIn = async (
    zones: StationCircle[],
    area: Area | null,
    asked: Question[],
    signal: AbortSignal,
) => {
    if (!area) return [];
    const pause = slicer(signal);
    const [w, s, e, n] = turf.bbox(area);
    const reach =
        turf.convertLength(
            zoneRadius.get(),
            hidingRadiusUnits.get(),
            "meters",
        ) + NEAR_M;
    const from = asked.map(askedFrom);
    const isNear = (stops: StationPlace[]) =>
        stops.some((stop) =>
            from.some(
                (at) => turf.distance(at, stop, { units: "meters" }) <= reach,
            ),
        );
    const found: StationCircle[] = [];
    for (const zone of zones) {
        await pause();
        const [zw, zs, ze, zn] = turf.bbox(zone);
        if (zw > e || ze < w || zs > n || zn < s) continue;
        const stops = zone.properties?.geometry
            ? allStops([zone.properties])
            : [];
        if (
            stops.some((stop) => turf.booleanPointInPolygon(stop, area)) ||
            ((!stops.length || isNear(stops)) &&
                turf.booleanIntersects(zone, area))
        ) {
            found.push(zone);
        }
    }
    return found;
};

/* The scenario on the screen */

export interface Scenario {
    steps: AssumedStep[];
    /** Null when nothing is left. */
    left: Area | null;
    /** Of what the real answers leave, 0 to 1. */
    share: number;
    /** Null while unknown and in the endgame. */
    stations: number | null;
}

export const scenario = atom<Scenario | null>(null);

const STEP_COLORS = ["#8E24AA", "#C2570C", "#00796B", "#AD1457", "#3949AB"];
const STEP_PATTERNS: Pattern[] = [
    "diagonal",
    "horizontal",
    "vertical",
    "zigzag",
    "grid",
];
export const stepColor = (index: number) =>
    STEP_COLORS[index % STEP_COLORS.length];

/**
 * Hatched is what is only assumed to be out, in the colour of its step; the
 * plain shade stays what is known. `drawn`: the draft whose answers are shown,
 * which has its own greyed out already.
 */
export const scenarioOverlays = (
    found: Scenario | null,
    drawn?: number,
): Overlay[] => {
    if (!found?.steps.length) return [];
    const overlays = found.steps.flatMap(({ key, cut }, i): Overlay[] =>
        cut && key !== drawn
            ? [
                  {
                      type: "area",
                      id: `cut:${key}`,
                      area: cut,
                      fill: stepColor(i),
                      fillOpacity: 0.16,
                      stroke: stepColor(i),
                      dashed: true,
                      pattern: STEP_PATTERNS[i % STEP_PATTERNS.length],
                  },
              ]
            : [],
    );
    // Untouched ground needs no second border
    if (found.left && found.steps.some((x) => x.cut)) {
        overlays.push({
            type: "area",
            id: "left",
            area: found.left,
            fill: stepColor(0),
            fillOpacity: 0,
            stroke: stepColor(found.steps.length - 1),
            dashed: true,
            strong: true,
        });
    }
    return overlays;
};
