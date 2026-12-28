/** Numbers from the rulebook of the home game. */
import * as turf from "@turf/turf";

import {
    type Distance,
    type Edition,
    edition,
    EDITIONS,
    type GameSize,
} from "@/lib/edition";
import type { Question } from "@/maps/schema";

import type { HouseRules } from "./model";

export type AskType = Question["id"] | "photo";

export const MINUTE = 60_000;

/** House rules for the time to answer; absent: as in the rulebook. */
export interface AnswerTimes {
    minutes?: number;
    photoMinutes?: number;
}

/** Whether tentacles can be asked: not in small games, but by house rule. */
export const hasTentacles = (
    size: GameSize | undefined,
    rules: Pick<HouseRules, "smallTentacles">,
) => size !== "small" || rules.smallTentacles === true;

export const QUESTION_MINUTES = 5;

/** How long the hiders have to answer. */
export const answerMinutes = (
    type: AskType,
    size: GameSize,
    times: AnswerTimes = {},
) =>
    type !== "photo"
        ? (times.minutes ?? QUESTION_MINUTES)
        : (times.photoMinutes ?? (size === "large" ? 20 : 10));

export const HIDING_MINUTES: Record<GameSize, number> = {
    small: 30,
    medium: 60,
    large: 180,
};

/** Cards the hiders draw and keep for an answer. */
export const CARDS: Record<AskType, { draw: number; keep: number }> = {
    matching: { draw: 3, keep: 1 },
    measuring: { draw: 3, keep: 1 },
    thermometer: { draw: 2, keep: 1 },
    radius: { draw: 2, keep: 1 },
    tentacles: { draw: 4, keep: 2 },
    photo: { draw: 1, keep: 1 },
};

/** Between two rounds, to plan the next hiding place. */
export const PLANNING_MINUTES = 10;

/** Longer distances come with larger games. */
export const thermometerDistances = (chosen: Edition, size: GameSize) =>
    EDITIONS[chosen].thermometer.slice(
        0,
        { small: 2, medium: 3, large: 4 }[size],
    );

/** The questions which exist once per level of division. */
export const DIVISIONS = ["zone", "letter-zone", "admin-measure"];

export type DistanceType = "radius" | "thermometer";

const MILE_KM = 1.609344;
const tidy = (value: number) => Number(value.toFixed(6));

/** One text for one distance, whatever the unit it was given in. */
export const measure = ({ value, unit }: Distance) => {
    if (unit === "miles") return `${tidy(value)}miles`;
    const km = unit === "meters" ? value / 1000 : value;
    const quarters = (km / MILE_KM) * 4;
    return Math.abs(quarters - Math.round(quarters)) < 1e-6
        ? `${Math.round(quarters) / 4}miles`
        : `${tidy(km)}kilometers`;
};

export const kilometers = ({ value, unit }: Distance) =>
    turf.convertLength(value, unit, "kilometers");

/** Each distance once, shortest first. */
export const sortedDistances = (list: readonly Distance[]) =>
    [...new Map(list.map((x) => [measure(x), x])).values()].sort(
        (a, b) => kilometers(a) - kilometers(b),
    );

/** The sizes which can be picked: of the house rules, else the standard ones. */
export const offeredDistances = (
    type: DistanceType,
    chosen: Edition,
    size: GameSize,
    rules: Pick<HouseRules, "distances">,
): Distance[] =>
    sortedDistances(
        rules.distances?.[type] ??
            (type === "radius"
                ? EDITIONS[chosen].radar
                : thermometerDistances(chosen, size)),
    );

/**
 * Whether seekers may type their own: radars unless the house rules forbid it,
 * also when they list own sizes, and thermometers only by house rule.
 */
export const freeDistance = (
    type: DistanceType,
    rules: Pick<HouseRules, "freeRadar" | "freeThermometer">,
) =>
    type === "radius" ? rules.freeRadar !== false : !!rules.freeThermometer;

/** Why this distance cannot be asked; null when it can. */
export const distanceProblem = (
    type: DistanceType,
    wanted: Distance,
    {
        edition: chosen,
        size,
        rules,
        areaKm = Infinity,
    }: {
        edition: Edition;
        size: GameSize;
        rules: HouseRules;
        /** How wide the game area is. */
        areaKm?: number;
    },
) => {
    if (type === "radius" && !rules.longRadars && kilometers(wanted) > areaKm) {
        return "Longer than the game area is wide";
    }
    const listed = offeredDistances(type, chosen, size, rules).some(
        (x) => measure(x) === measure(wanted),
    );
    return listed || freeDistance(type, rules)
        ? null
        : "Not a size in the house rules";
};

/**
 * Which question of the investigation book this is. Asking the same one again
 * costs more, wherever the seekers are and whatever line they ride.
 */
export const subjectOf = (question: Question): string => {
    const data = question.data as any;
    switch (question.id) {
        case "radius":
            return `radius:${measure({ value: data.radius, unit: data.unit })}`;
        case "thermometer": {
            if (data.distance) return `thermometer:${measure(data.distance)}`;
            const travelled = turf.distance(
                [data.lngA, data.latA],
                [data.lngB, data.latB],
                { units: "kilometers" },
            );
            const chosen = EDITIONS[edition.get() ?? "metric"].thermometer;
            // The longest one they travelled far enough for
            const card =
                chosen.findLast(
                    (x) =>
                        turf.convertLength(x.value, x.unit, "kilometers") <=
                        travelled * 1.03,
                ) ?? chosen[0];
            return `thermometer:${measure(card)}`;
        }
        case "tentacles":
            return `tentacles:${data.locationType}`;
        case "matching":
        case "measuring": {
            const type = String(data.type).replace(/-full$/, "");
            const level = DIVISIONS.includes(type) && data.cat?.adminLevel;
            return `${question.id}:${type}${level ? `:${level}` : ""}`;
        }
    }
};
