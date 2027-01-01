/** Numbers from the rulebook of the home game. */
import * as turf from "@turf/turf";
import _ from "lodash";

import { AREA_PACKS, type AreaPack, type RegionalQuestion } from "@/lib/areas";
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

/** The levels of division which the map knows. */
export const LEVELS = [2, 3, 4, 5, 6, 7, 8, 9, 10];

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
    rules: Pick<HouseRules, "distances" | "xRadar" | "xThermometer" | "picks">,
): Distance[] =>
    !isAsked(type, rules)
        ? []
        : sortedDistances(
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
    rules: Pick<
        HouseRules,
        "freeRadar" | "freeThermometer" | "xRadar" | "picks"
    >,
) =>
    isAsked(type, rules) &&
    (type !== "radius"
        ? !!rules.freeThermometer
        : rules.xRadar
          ? rules.freeRadar === true
          : rules.freeRadar !== false);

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
    if (!isAsked(type, rules)) return "Off in the house rules";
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

/* The regional game: questions of the place itself, see `areas.ts` */

const LOCAL = "local:";

/** How lists name a regional question: "local:" and its id. */
export type LocalValue = `local:${string}`;

/** The id of a regional question, undefined for any other. */
export const localOf = (value: string | undefined) =>
    value?.startsWith(LOCAL) ? value.slice(LOCAL.length) : undefined;

/** What a list calls the kind of this question: "museum", "local:brewery". */
export const valueOf = (data: object): string => {
    const { type, locationType, local } = data as Record<string, string>;
    const value = locationType ?? type;
    return value === "local" ? `${LOCAL}${local}` : value;
};

/** The fields of a question which say what it is about, from `valueOf`. */
export const kindFields = (kind: string, value: string | undefined) => {
    const local = localOf(value);
    return {
        [kind === "tentacles" ? "locationType" : "type"]:
            local === undefined ? value : "local",
        ...(local !== undefined && { local }),
    };
};

/** Of all packs, wherever the game is: old questions keep their name. */
const REGIONAL = new Map(
    AREA_PACKS.flatMap((pack) =>
        (pack.questions ?? []).map(
            (question) => [question.id, { pack, question }] as const,
        ),
    ),
);

export const regionalById = (
    id: string | undefined,
): { pack: AreaPack; question: RegionalQuestion } | undefined =>
    REGIONAL.get(id ?? "");

/** Whether it is about how the name of a station ends. */
export const isEnding = ({ id, data }: { id: string; data: object }) => {
    const { type, local } = data as Record<string, string>;
    return (
        id === "matching" &&
        type === "local" &&
        regionalById(local)?.question.about === "ending"
    );
};

const kindOfSubject = (pack: AreaPack, subject: string) => {
    const [kind, id] = subject.split(":");
    return pack.questions
        ?.find((x) => x.id === id)
        ?.kinds.find((x) => x.kind === kind);
};

let readRegion = (): AreaPack | null => null;

/** `regionalGame.ts` tells where the game is, which needs the map. */
export const readRegionFrom = (read: () => AreaPack | null) => {
    readRegion = read;
};

type RegionalRules = Pick<HouseRules, "regional">;

/** The pack whose regional game is played now, else null. */
export const regionOn = ({ regional }: RegionalRules): AreaPack | null => {
    // Without a choice nothing has to be worked out
    if (!regional || !Object.values(regional).some((x) => x.on)) return null;
    const pack = readRegion();
    return pack && regional[pack.id]?.on ? pack : null;
};

/** Whether the pack decides about this question, until a switch does. */
export const isRegional = (pack: AreaPack, subject: string) =>
    subject.startsWith("photo:") ||
    !!kindOfSubject(pack, subject) ||
    !!pack.swapsOut?.includes(subject) ||
    !!pack.swapsIn?.includes(subject);

/** How a question of the regional game starts; undefined: as elsewhere. */
export const regionalStart = (pack: AreaPack, subject: string) => {
    const own = kindOfSubject(pack, subject);
    if (own) return !own.off && !isOtherReach(subject);
    if (pack.swapsOut?.includes(subject)) return false;
    if (
        pack.swapsIn?.includes(subject) ||
        pack.photos?.some((x) => `photo:${x.id}` === subject)
    ) {
        return true;
    }
    return undefined;
};

/** What the level and the distances of tentacles say, whatever is switched. */
export const tentacleSetting = <T extends TentacleRules>(rules: T) =>
    _.omit(rules, "picks", "regional");

/** The rules without their regional game. */
export const withoutRegion = <T extends RegionalRules>(rules: T): T =>
    rules.regional ? (_.omit(rules, "regional") as T) : rules;

/* Tentacles: which can be asked, and how far they reach */

export type TentacleLevel = NonNullable<HouseRules["tentacles"]>;
type TentacleRules = Pick<
    HouseRules,
    | "tentacles"
    | "tentacleNear"
    | "tentacleFar"
    | "smallTentacles"
    | "picks"
    | "extras"
    | "regional"
>;

export const TENTACLE_KINDS = {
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
) => tentacleKinds(size, rules).length > 0;

/** The categories of the investigation book in use, as in its menu. */
export const askTypes = (
    size: GameSize | undefined,
    rules: TentacleRules & Pick<HouseRules, "measuring">,
): AskType[] => [
    ...(["radius", "thermometer"] as const).filter((x) => isAsked(x, rules)),
    ...(hasTentacles(size, rules) ? (["tentacles"] as const) : []),
    "matching",
    ...(rules.measuring === false ? [] : (["measuring"] as const)),
    ...(hasWeather(rules) ? (["weather"] as const) : []),
    "photo",
];

const ALL_TENTACLES: TentacleKind[] = [
    ...TENTACLE_KINDS.far,
    ...TENTACLE_KINDS.near,
];

/** The usual kinds which the level allows, switched off or not. */
export const levelTentacles = (
    size: GameSize | undefined,
    rules: TentacleRules,
): TentacleKind[] =>
    ({ none: [], near: TENTACLE_KINDS.near, both: ALL_TENTACLES })[
        tentacleLevel(size, rules)
    ];

/** Regional kinds which reach farther than this, in km, are large ones. */
const NEAR_KM = 5;

/** The level a kind belongs to, a regional one by its own reach. */
export const levelOfTentacle = (kind: string): "near" | "far" => {
    const own = regionalById(localOf(kind))?.question.kinds.find(
        (x) => x.reach,
    );
    const near = own
        ? own.reach! <= NEAR_KM
        : (TENTACLE_KINDS.near as string[]).includes(kind);
    return near ? "near" : "far";
};

/** A tentacle of one kind of place at one distance. */
export interface TentacleOffer {
    kind: TentacleKind;
    reach: "near" | "far";
    /** "tentacles:museum"; at its other distance "tentacles:museum:far". */
    subject: string;
}

const otherReach = (kind: string) =>
    levelOfTentacle(kind) === "near" ? "far" : "near";

/** About the distance at which the rulebook does not have it. */
export const isOtherReach = (subject: string) =>
    /^tentacles:.+:(near|far)$/.test(subject);

/** The switch for the distance at which the rulebook does not have it. */
export const otherSubject = (kind: string) =>
    `${subjectOfPlace("tentacles", kind)}:${otherReach(kind)}`;

/**
 * All tentacles which can be asked, the usual first one first, those at their
 * other distance last. Each has a switch of its own within the level.
 */
export const tentacleOffers = (
    size: GameSize | undefined,
    rules: TentacleRules,
): TentacleOffer[] => {
    const level = tentacleLevel(size, rules);
    if (level === "none") return [];
    const kinds = [
        ...ALL_TENTACLES,
        ...(regionOn(rules)?.questions ?? [])
            .filter((x) => x.kinds.some((y) => y.kind === "tentacles"))
            .map((x): LocalValue => `${LOCAL}${x.id}`),
    ];
    return [
        ...kinds.map((kind) => ({
            kind,
            reach: levelOfTentacle(kind),
            subject: subjectOfPlace("tentacles", kind),
        })),
        ...kinds.map((kind) => ({
            kind,
            reach: otherReach(kind),
            subject: otherSubject(kind),
        })),
    ].filter(
        (x) =>
            (level === "both" || x.reach === "near") &&
            isAsked(x.subject, rules),
    ) as TentacleOffer[];
};

/** The kinds of place which can be asked, at whatever distance. */
export const tentacleKinds = (
    size: GameSize | undefined,
    rules: TentacleRules,
): TentacleKind[] => _.uniq(tentacleOffers(size, rules).map((x) => x.kind));

/** Both distances, whether they can be asked or not. */
export const tentacleDistances = (
    chosen: Edition,
    rules: TentacleRules,
): Record<"near" | "far", Distance> => ({
    near: rules.tentacleNear ?? EDITIONS[chosen].tentacles.near,
    far: rules.tentacleFar ?? EDITIONS[chosen].tentacles.far,
});

/** The levels of which at least one kind can be asked. */
const tentacleReach = (size: GameSize | undefined, rules: TentacleRules) => {
    const offers = tentacleOffers(size, rules);
    return (["near", "far"] as const).filter((level) =>
        offers.some((x) => x.reach === level),
    );
};

/** How far a question about this kind of place reaches at first. */
export const tentacleDistance = (
    chosen: Edition,
    kind: TentacleKind | "custom",
    size: GameSize | undefined,
    rules: TentacleRules,
): Distance => {
    const reach =
        kind === "custom"
            ? tentacleReach(size, rules).join() === "near"
                ? "near"
                : "far"
            : (tentacleOffers(size, rules).find((x) => x.kind === kind)
                  ?.reach ?? levelOfTentacle(kind));
    return tentacleDistances(chosen, rules)[reach];
};

/** All distances at which this kind of place can be asked, the nearest first. */
export const distancesOfTentacle = (
    chosen: Edition,
    kind: TentacleKind | "custom",
    size: GameSize | undefined,
    rules: TentacleRules,
): Distance[] => {
    const all = tentacleDistances(chosen, rules);
    return sortedDistances(
        kind === "custom"
            ? offeredTentacles(chosen, size, rules)
            : tentacleOffers(size, rules)
                  .filter((x) => x.kind === kind)
                  .map((x) => all[x.reach]),
    );
};

/** The kinds which can be asked by how far they reach, the nearest first. */
export const tentaclesByReach = (
    chosen: Edition,
    size: GameSize | undefined,
    rules: TentacleRules,
): { distance: Distance; kinds: TentacleKind[] }[] => {
    const offers = tentacleOffers(size, rules);
    const all = tentacleDistances(chosen, rules);
    return sortedDistances(offers.map((x) => all[x.reach])).map((distance) => ({
        distance,
        kinds: _.uniq(
            offers
                .filter((x) => measure(all[x.reach]) === measure(distance))
                .map((x) => x.kind),
        ),
    }));
};

/** The distances which can be asked. */
export const offeredTentacles = (
    chosen: Edition,
    size: GameSize | undefined,
    rules: TentacleRules,
): Distance[] => {
    const distances = tentacleDistances(chosen, rules);
    return tentacleReach(size, rules).map((level) => distances[level]);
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

type RulesInForce = {
    size?: GameSize;
    rules: TentacleRules;
};
let readRules = (): RulesInForce => ({ rules: {} });

/** The ledger tells where to read them, as the schema cannot import it. */
export const readRulesFrom = (read: () => RulesInForce) => {
    readRules = read;
};

export const rulesInForce = () => readRules().rules;

/** The same for the game of now. */
export const tentacleDistanceNow = (
    chosen: Edition,
    kind: TentacleKind | "custom",
) => {
    const { size, rules } = readRules();
    return tentacleDistance(chosen, kind, size, rules);
};

/** At the distance which only the house rules give it, a question of its own. */
const subjectOfTentacle = (data: any) => {
    const kind = valueOf(data);
    const subject = subjectOfPlace("tentacles", kind);
    if (kind === "custom") return subject;
    const all = tentacleDistances(edition.get() ?? "metric", rulesInForce());
    const asked = measure({ value: data.radius, unit: data.unit });
    return asked === measure(all[otherReach(kind)]) &&
        asked !== measure(all[levelOfTentacle(kind)])
        ? otherSubject(kind)
        : subject;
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
            return subjectOfTentacle(data);
        case "matching":
        case "measuring": {
            const subject = subjectOfPlace(question.id, valueOf(data));
            const level = DIVISIONS.includes(data.type) && data.cat?.adminLevel;
            return `${subject}${level ? `:${level}` : ""}`;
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

/** Places the players draw themselves: off unless they want them. */
const DRAWN_PLACES = [
    "matching:custom-points",
    "measuring:custom-measure",
    "tentacles:custom",
];

export const isNewQuestion = (subject: string) => {
    const [kind, value] = subject.split(":");
    return (
        kind === "weather" ||
        (kind === "matching" && NEW_MATCHING.includes(value))
    );
};

/** As in `subjectOf`, without the level of a division. */
export const subjectOfPlace = (kind: string, value: string) =>
    `${kind}:${localOf(value) ?? value.replace(/-full$/, "")}`;

type AskedRules = Pick<HouseRules, "picks" | "extras" | "regional">;

/**
 * Whether a question, by subject, is in play: matching, measuring, weather and
 * tentacles; "radius" and "thermometer" as a whole; one level of a division
 * ("matching:zone:6"), which also needs the question itself; in a regional game also the photos of the place. What is chosen
 * there comes first, then what it switches by itself, then the usual rules.
 * Tentacles also need their level, see `tentacleKinds`.
 */
export const isAsked = (subject: string, rules: AskedRules): boolean => {
    const [kind, value] = subject.split(":");
    const pack = regionOn(rules);
    const here =
        pack &&
        (rules.regional![pack.id].picks?.[subject] ??
            regionalStart(pack, subject));
    if (typeof here === "boolean") return here;
    // Of another place, or while its game is off
    if (REGIONAL.has(value)) return false;
    return (
        rules.picks?.[subject] ??
        // The level of a division, whose question is switched apart
        (/:\d+$/.test(subject) ||
            (!isNewQuestion(subject) &&
                !DRAWN_PLACES.includes(subject) &&
                !isOtherReach(subject) &&
                (hasExtras(rules) || !isExtra(kind, value))))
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
