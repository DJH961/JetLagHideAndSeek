import * as turf from "@turf/turf";

import { isEnding } from "@/lib/game/rules";
import { type Area, computeQuestionArea, type MapArea } from "@/maps/engine";
import { isLineQuestion } from "@/maps/lines";
import type { Question, TentacleQuestion } from "@/maps/schema";

import { throwIfAborted } from "./api/abort";
import { canBeNone, isNone, NONE_LABEL } from "./none";
import { hasNone } from "./questions/none";
import { tentaclePartition } from "./questions/tentacles";

/** One answer the hider could give. */
export interface PossibleAnswer {
    /**
     * Stable within a question: "yes"/"no" for radius (inside/outside),
     * "warmer"/"colder", "same"/"different"/"shorter"/"longer",
     * "closer"/"further", "higher"/"lower", and for tentacles the place id or "none".
     */
    id: string;
    /** Short text such as "Inside", "Warmer" or the place name. */
    label: string;
    /** Merged into `question.data` (with `answered: true`) when picked. */
    patch: Record<string, unknown>;
    color: string;
    /** Where the hider could be with this answer; null when impossible. */
    area: Area | null;
}

/** A possible answer before its area is known. */
export type AnswerChoice = Omit<PossibleAnswer, "area">;

/** These types only rule out hiding zones, never parts of the map. */
const ZONE_ONLY_TYPES = new Set([
    "aquarium",
    "zoo",
    "theme_park",
    "peak",
    "museum",
    "hospital",
    "cinema",
    "library",
    "golf_course",
    "consulate",
    "park",
    "same-first-letter-station",
    "same-length-station",
    "same-train-line",
    "same-line",
    "same-mode",
    "mcdonalds",
    "seven11",
    "rail-measure",
    // Told by looking at the map
    "street",
]);

/** False when answering changes the hiding zones but not the map area. */
export const affectsArea = (question: Question) =>
    !(
        (question.id === "matching" || question.id === "measuring") &&
        (ZONE_ONLY_TYPES.has(question.data.type) || isEnding(question))
    );

const isLength = (question: Question) =>
    question.id === "matching" && question.data.type === "same-length-station";

const BLUE = "#0072B2";
const VERMILLION = "#D55E00";
const PURPLE = "#882255";
const NONE_COLOR = "#6B7280";

/** Readable on a light map and mostly distinct with colour blindness. */
export const PLACE_COLORS = [
    BLUE,
    VERMILLION,
    "#009E73",
    "#CC79A7",
    "#E69F00",
    "#56B4E9",
    PURPLE,
    "#332288",
    "#117733",
    "#999933",
    "#AA4499",
    "#661100",
];

const choice = (
    id: string,
    label: string,
    patch: Record<string, unknown>,
    color: string,
): AnswerChoice => ({
    id,
    label,
    patch: { ...patch, answered: true },
    color,
});

/** Ids of places seen so far, for saved picks which lack their own. */
const knownPlaces = new Map<string, string>();

const placeKey = (place: any) =>
    `${place.properties?.name}@${place.geometry.coordinates.join(",")}`;

const ownPlaceId = (place: any): string | undefined => {
    const id = place.properties?.id ?? place.id;
    return id === undefined || id === null || id === ""
        ? undefined
        : String(id);
};

const placeId = (place: any) =>
    ownPlaceId(place) ?? place.geometry.coordinates.join(",");

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/** Namesakes are told apart by where they are seen from the seekers. */
const placeLabels = (question: TentacleQuestion, places: any[]) => {
    const names = places.map(
        (place) => String(place.properties?.name || "") || "Unnamed place",
    );
    const count = (list: string[], value: string) =>
        list.filter((x) => x === value).length;
    const center = [question.lng!, question.lat!];
    const unit = { miles: "mi", kilometers: "km", meters: "m" }[question.unit];

    const described = names.map((name, i) => {
        if (count(names, name) === 1) return name;
        const to = places[i].geometry.coordinates;
        const bearing = turf.bearing(center, to);
        const direction = COMPASS[Math.round((bearing + 360) / 45) % 8];
        const distance = turf.distance(center, to, { units: question.unit });
        return `${name} (${Number(distance.toFixed(question.unit === "meters" ? 0 : 1))} ${unit} ${direction})`;
    });

    const seen = new Map<string, number>();
    return described.map((label) => {
        if (count(described, label) === 1) return label;
        const n = (seen.get(label) ?? 0) + 1;
        seen.set(label, n);
        return `${label} #${n}`;
    });
};

/** A colour per place which none of its closest neighbours has. */
const placeColors = (places: any[]) => {
    const colors: string[] = [];
    places.forEach((place, i) => {
        const taken = new Set(
            places
                .slice(0, i)
                .map((other, j) => ({
                    color: colors[j],
                    distance: turf.distance(place, other),
                }))
                .sort((a, b) => a.distance - b.distance)
                .slice(0, PLACE_COLORS.length - 1)
                .map((x) => x.color),
        );
        for (let step = 0; step < PLACE_COLORS.length; step++) {
            const color = PLACE_COLORS[(i + step) % PLACE_COLORS.length];
            if (!taken.has(color)) {
                colors.push(color);
                break;
            }
        }
    });
    return colors;
};

const tentacleChoices = async (
    question: TentacleQuestion,
    signal?: AbortSignal,
) => {
    const { points } = await tentaclePartition(question, { signal });
    throwIfAborted(signal);

    const seen = new Set<string>();
    const places = points.features.filter((place: any) => {
        const id = placeId(place);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
    });
    const labels = placeLabels(question, places);
    const colors = placeColors(places);

    return [
        ...places.map((place: any, i: number) => {
            const id = placeId(place);
            knownPlaces.set(placeKey(place), id);
            const location = {
                type: "Feature",
                geometry: place.geometry,
                ...(place.id !== undefined && { id: place.id }),
                properties: { ...place.properties },
            };
            return choice(id, labels[i], { location }, colors[i]);
        }),
        choice("none", "Not within reach", { location: false }, NONE_COLOR),
    ];
};

/** The answers which make sense here: "There is none" only where it is so. */
export const offeredChoices = async (
    question: Question,
    signal?: AbortSignal,
): Promise<AnswerChoice[]> => {
    const choices = await answerChoices(question, signal);
    if (!canBeNone(question)) return choices;
    const none = await hasNone(question, { signal });
    throwIfAborted(signal);
    return choices.filter((x) => (x.id === "none") === none);
};

/**
 * All answers to a question, without their areas. "There is none" is always
 * among them, as the map can lack a place which is there, or the other way.
 */
export const answerChoices = async (
    question: Question,
    signal?: AbortSignal,
): Promise<AnswerChoice[]> => {
    const choices = await plainChoices(question, signal);
    return canBeNone(question)
        ? [
              ...choices.map((x) => ({
                  ...x,
                  patch: { ...x.patch, none: false },
              })),
              choice("none", NONE_LABEL, { none: true }, NONE_COLOR),
          ]
        : choices;
};

const plainChoices = async (
    question: Question,
    signal?: AbortSignal,
): Promise<AnswerChoice[]> => {
    throwIfAborted(signal);
    switch (question.id) {
        case "radius":
            return [
                choice("yes", "Inside", { within: true }, BLUE),
                choice("no", "Outside", { within: false }, VERMILLION),
            ];
        case "thermometer":
            return [
                choice("warmer", "Warmer", { warmer: true }, VERMILLION),
                choice("colder", "Colder", { warmer: false }, BLUE),
            ];
        case "tentacles":
            return tentacleChoices(question.data, signal);
        case "matching":
            if (question.data.lengthComparison && isLength(question)) {
                return (
                    [
                        ["shorter", "Shorter", BLUE],
                        ["same", "Same", PURPLE],
                        ["longer", "Longer", VERMILLION],
                    ] as const
                ).map(([id, label, color]) =>
                    choice(
                        id,
                        label,
                        { lengthComparison: id, same: id === "same" },
                        color,
                    ),
                );
            }
            return isLineQuestion(question)
                ? [
                      choice("same", "Yes", { same: true }, BLUE),
                      choice("different", "No", { same: false }, VERMILLION),
                  ]
                : [
                      choice("same", "Same", { same: true }, BLUE),
                      choice(
                          "different",
                          "Different",
                          { same: false },
                          VERMILLION,
                      ),
                  ];
        case "measuring":
            return [
                choice("closer", "Closer", { hiderCloser: true }, BLUE),
                choice(
                    "further",
                    "Further",
                    { hiderCloser: false },
                    VERMILLION,
                ),
            ];
        case "weather":
            return [
                choice("higher", "Higher", { higher: true }, VERMILLION),
                choice("lower", "Lower", { higher: false }, BLUE),
            ];
    }
};

/**
 * Every possible answer with its area inside `mapData`. The areas together
 * cover `mapData` and don't overlap, except for weather: where the values are
 * equal, either answer is right. Errors and aborts reject as in
 * `computeQuestionArea`.
 */
export const possibleAnswers = async (
    question: Question,
    mapData: MapArea,
    signal?: AbortSignal,
): Promise<PossibleAnswer[]> => {
    const answers: PossibleAnswer[] = [];
    // One after another, so that they share whatever the first one loads.
    for (const answer of await offeredChoices(question, signal)) {
        const patched = {
            ...question,
            data: { ...question.data, ...answer.patch, hidden: false },
        } as Question;
        answers.push({
            ...answer,
            area: await computeQuestionArea(patched, mapData, signal),
        });
    }
    return answers;
};

/** Id of the answer currently saved, or null while not answered. */
export const currentAnswerId = (question: Question): string | null => {
    if (question.data.answered === false) return null;
    if (isNone(question)) return "none";
    switch (question.id) {
        case "radius":
            return question.data.within ? "yes" : "no";
        case "thermometer":
            return question.data.warmer ? "warmer" : "colder";
        case "tentacles": {
            const { location } = question.data;
            if (!location) return "none";
            return (
                ownPlaceId(location) ??
                knownPlaces.get(placeKey(location)) ??
                placeId(location)
            );
        }
        case "matching":
            if (question.data.lengthComparison && isLength(question)) {
                return question.data.lengthComparison;
            }
            return question.data.same ? "same" : "different";
        case "measuring":
            return question.data.hiderCloser ? "closer" : "further";
        case "weather":
            return question.data.higher ? "higher" : "lower";
    }
};
