/** Numbers from the rulebook of the home game. */
import * as turf from "@turf/turf";

import {
    type Distance,
    type Edition,
    edition,
    EDITIONS,
    EXPERT_DISTANCES,
    formatDistance,
    type GameSize,
} from "@/lib/edition";
import type { Question, TentacleKind } from "@/maps/schema";
import { METRIC_IDS } from "@/maps/weather";

import type { HouseRules } from "./model";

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
    weather: { draw: 2, keep: 1 },
};

/** By house rule a "no" to one of these gives the hiders more. */
export const PUNISHED: AskType[] = ["matching", "radius", "thermometer"];

/** `no`: the seekers got a negative answer; counts only with `double`. */
export const cardsOf = (type: AskType, double = false, no = false) =>
    !double || !PUNISHED.includes(type)
        ? CARDS[type]
        : no
          ? { draw: 4, keep: 2 }
          : { draw: 2, keep: 1 };

/** Whether an answer, as fields of the question, is a "no". */
export const isNo = (type: AskType, answer: Record<string, unknown>) =>
    (type === "radius" && answer.within === false) ||
    (type === "thermometer" && answer.warmer === false) ||
    // "There is none" tells the seekers nothing about the hiders
    (type === "matching" && answer.same === false && !answer.none);

export const cardLine = (type: AskType, double = false) => {
    const { draw, keep } = cardsOf(type, double);
    const line = `Hiders draw ${draw}, keep ${keep}`;
    if (!double || !PUNISHED.includes(type)) return line;
    const no = cardsOf(type, true, true);
    return `${line}. For a "no": draw ${no.draw}, keep ${no.keep}`;
};

/** Between two rounds, to plan the next hiding place. */
export const PLANNING_MINUTES = 10;

/** Longer distances come with larger games. */
export const thermometerDistances = (chosen: Edition, size: GameSize) =>
    EDITIONS[chosen].thermometer.slice(
        0,
        { small: 2, medium: 3, large: 4 }[size],
    );

/** How exact questions about degrees are: whole ones only in large games. */
export const degreeStep = (type: string | undefined, size: GameSize) =>
    type?.startsWith("degree-") ? { step: size === "large" ? 1 : 0.1 } : {};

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

/** Fewer sizes, by house rule. */
export const hasShortList = (
    type: DistanceType,
    rules: Pick<HouseRules, "xRadar" | "xThermometer">,
) => (type === "radius" ? rules.xRadar : rules.xThermometer) === true;

/** The sizes which can be picked: of the house rules, else the standard ones. */
export const offeredDistances = (
    type: DistanceType,
    chosen: Edition,
    size: GameSize,
    rules: Pick<HouseRules, "distances" | "xRadar" | "xThermometer">,
): Distance[] =>
    sortedDistances(
        rules.distances?.[type] ??
            (hasShortList(type, rules)
                ? EXPERT_DISTANCES[chosen][type][size]
                : type === "radius"
                  ? EDITIONS[chosen].radar
                  : thermometerDistances(chosen, size)),
    );

/**
 * Whether seekers may type their own: radars unless the house rules forbid it,
 * also when they list own sizes, and thermometers only by house rule. The
 * short list has only what is on it, unless the players allow more.
 */
export const freeDistance = (
    type: DistanceType,
    rules: Pick<HouseRules, "freeRadar" | "freeThermometer" | "xRadar">,
) =>
    type !== "radius"
        ? !!rules.freeThermometer
        : rules.xRadar
          ? rules.freeRadar === true
          : rules.freeRadar !== false;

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

/* Tentacles: which can be asked, and how far they reach */

export type TentacleLevel = NonNullable<HouseRules["tentacles"]>;
type TentacleRules = Pick<
    HouseRules,
    "tentacles" | "tentacleNear" | "tentacleFar" | "smallTentacles"
>;

const TENTACLE_KINDS = {
    near: ["museum", "library", "cinema", "hospital"],
    far: ["theme_park", "zoo", "aquarium", "metro"],
} satisfies Record<"near" | "far", TentacleKind[]>;

/** By the house rules, else as in the rulebook for this size. */
export const tentacleLevel = (
    size: GameSize | undefined,
    { tentacles, smallTentacles }: TentacleRules,
): TentacleLevel => {
    if (tentacles) return tentacles;
    if (size === "small") return smallTentacles === true ? "both" : "none";
    return size === "medium" ? "near" : "both";
};

export const hasTentacles = (
    size: GameSize | undefined,
    rules: TentacleRules,
) => tentacleLevel(size, rules) !== "none";

/** The categories of the investigation book in use, as in its menu. */
export const askTypes = (
    size: GameSize | undefined,
    rules: TentacleRules & Pick<HouseRules, "measuring" | "picks">,
): AskType[] => [
    "radius",
    "thermometer",
    ...(hasTentacles(size, rules) ? (["tentacles"] as const) : []),
    "matching",
    ...(rules.measuring === false ? [] : (["measuring"] as const)),
    ...(hasWeather(rules) ? (["weather"] as const) : []),
    "photo",
];

/** The kinds of place which can be asked, the usual first one first. */
export const tentacleKinds = (
    size: GameSize | undefined,
    rules: TentacleRules,
): TentacleKind[] =>
    ({
        none: [],
        near: TENTACLE_KINDS.near,
        both: [...TENTACLE_KINDS.far, ...TENTACLE_KINDS.near],
    })[tentacleLevel(size, rules)];

/** Both distances, whether they can be asked or not. */
export const tentacleDistances = (
    chosen: Edition,
    rules: TentacleRules,
): Record<"near" | "far", Distance> => ({
    near: rules.tentacleNear ?? EDITIONS[chosen].tentacles.near,
    far: rules.tentacleFar ?? EDITIONS[chosen].tentacles.far,
});

/** How far a question about this kind of place reaches. */
export const tentacleDistance = (
    chosen: Edition,
    kind: TentacleKind | "custom",
    size: GameSize | undefined,
    rules: TentacleRules,
): Distance => {
    const near =
        kind === "custom"
            ? tentacleLevel(size, rules) === "near"
            : (TENTACLE_KINDS.near as string[]).includes(kind);
    return tentacleDistances(chosen, rules)[near ? "near" : "far"];
};

/** The distances which can be asked. */
export const offeredTentacles = (
    chosen: Edition,
    size: GameSize | undefined,
    rules: TentacleRules,
): Distance[] => {
    const { near, far } = tentacleDistances(chosen, rules);
    return { none: [], near: [near], both: [near, far] }[
        tentacleLevel(size, rules)
    ];
};

/** "none", "2 km" or "2 + 25 km". */
export const tentacleText = (
    chosen: Edition,
    size: GameSize | undefined,
    rules: TentacleRules,
) => {
    const texts = offeredTentacles(chosen, size, rules).map(formatDistance);
    if (!texts.length) return "none";
    const unit = texts[0].split(" ")[1];
    // The unit once, if it is the same
    return texts.length === 2 && texts[1].endsWith(` ${unit}`)
        ? `${texts[0].split(" ")[0]} + ${texts[1]}`
        : texts.join(" + ");
};

type RulesInForce = { size?: GameSize; rules: TentacleRules };
let readRules = (): RulesInForce => ({ rules: {} });

/** The ledger tells where to read them, as the schema cannot import it. */
export const readRulesFrom = (read: () => RulesInForce) => {
    readRules = read;
};

/** The same for the game of now. */
export const tentacleDistanceNow = (
    chosen: Edition,
    kind: TentacleKind | "custom",
) => {
    const { size, rules } = readRules();
    return tentacleDistance(chosen, kind, size, rules);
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
        case "weather":
            return `weather:${data.metric}`;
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

/* Which questions can be asked */

/** What the show asks and the rulebook does not list; on unless left out. */
const EXTRAS: Record<string, readonly string[]> = {
    matching: [
        "major-city",
        "letter-zone",
        "same-mode",
        "same-first-letter-station",
        "length-compare",
    ],
    measuring: ["city", "mcdonalds", "seven11"],
};

/** In neither, so off unless the players want them, as is all weather. */
const NEW_MATCHING = [
    "elevation",
    "ecoregion",
    "sea",
    "foreign-country",
    "degree-lat",
    "degree-lng",
    "zoo-aquarium",
];

/** Whether this question is one of the show only. */
export const isExtra = (kind: string, value: string) =>
    !!EXTRAS[kind]?.includes(value);

export const hasExtras = (rules: Pick<HouseRules, "extras">) =>
    rules.extras !== false;

export const isNewQuestion = (subject: string) => {
    const [kind, value] = subject.split(":");
    return (
        kind === "weather" ||
        (kind === "matching" && NEW_MATCHING.includes(value))
    );
};

/** As in `subjectOf`, without the level of a division. */
export const subjectOfPlace = (kind: string, value: string) =>
    `${kind}:${value.replace(/-full$/, "")}`;

type AskedRules = Pick<HouseRules, "picks" | "extras">;

/** Whether a question, by subject, is in play: matching, measuring, weather. */
export const isAsked = (subject: string, rules: AskedRules): boolean => {
    const [kind, value] = subject.split(":");
    return (
        rules.picks?.[subject] ??
        (!isNewQuestion(subject) && (hasExtras(rules) || !isExtra(kind, value)))
    );
};

export const hasWeather = (rules: AskedRules) =>
    METRIC_IDS.some((id) => isAsked(`weather:${id}`, rules));

/**
 * What a new question about the station name's length starts with: the show
 * asks for shorter or longer, the rulebook for a yes or no.
 */
export const lengthStart = (value: string, rules: AskedRules) =>
    value === "same-length-station" && isAsked("matching:length-compare", rules)
        ? { lengthComparison: "same" as const }
        : {};
