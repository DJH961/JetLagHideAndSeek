/** Numbers from the rulebook of the home game. */
import * as turf from "@turf/turf";

import { type Edition, edition, EDITIONS, type GameSize } from "@/lib/edition";
import type { Question } from "@/maps/schema";

export type AskType = Question["id"] | "photo";

export const MINUTE = 60_000;

/** House rules for the time to answer; absent: as in the rulebook. */
export interface AnswerTimes {
    minutes?: number;
    photoMinutes?: number;
}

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

const distance = (value: number, unit: string) =>
    unit === "meters" ? `${value / 1000}kilometers` : `${value}${unit}`;

/**
 * Which question of the investigation book this is. Asking the same one again
 * costs more, wherever the seekers are and whatever line they ride.
 */
export const subjectOf = (question: Question): string => {
    const data = question.data as any;
    switch (question.id) {
        case "radius":
            return `radius:${distance(data.radius, data.unit)}`;
        case "thermometer": {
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
            return `thermometer:${distance(card.value, card.unit)}`;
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
