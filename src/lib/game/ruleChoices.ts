/**
 * House rules as they are chosen: which questions can be asked, one by one, and
 * three sets of them. None is a rule of its own, only a choice of those which
 * also can be made singly. "Common" is what an absent rule means, and what a
 * new game starts with; "Standard" is the rulebook as printed.
 */
import {
    CATEGORIES,
    type CategoryKind,
    findCategory,
} from "@/components/cards/categories";
import type { AreaPack } from "@/lib/areas";
import type { GameSize } from "@/lib/edition";
import { METRIC_IDS, METRICS } from "@/maps/weather";

import type { HouseRules } from "./model";
import { packPhotos, photosInPlay, photoSubject } from "./photoRules";
import { pickRegional, regionOf } from "./regionalGame";
import {
    DIVISIONS,
    freeDistance,
    isAsked,
    isExtra,
    isNewQuestion,
    kilometers,
    levelOfTentacle,
    LEVELS,
    otherSubject,
    subjectOfPlace,
    TENTACLE_KINDS,
    tentacleLevel,
    tentacleOffers,
    withoutRegion,
} from "./rules";

export type QuestionKind = "matching" | "measuring" | "weather" | "tentacles";

export interface QuestionChoice {
    subject: string;
    name: string;
    kind: QuestionKind;
    group: string;
    /** Not in the rulebook of the base game. */
    added: boolean;
    /** Of a tentacle: the distance at which the rulebook does not have it. */
    other?: "near" | "far";
    /** Its name where the distance is said already. */
    short?: string;
}

/** Zones, points and places which the players draw themselves. */
const CUSTOM = "Custom";

/** About how a question is asked, not one of its own. */
export const LENGTH_COMPARE = "matching:length-compare";

const placeChoices = (kind: "matching" | "measuring"): QuestionChoice[] =>
    CATEGORIES[kind]
        .filter(({ group }) => group !== "Old")
        .map(({ group, name, value }) => {
            const subject = subjectOfPlace(kind, value);
            return {
                subject,
                name,
                kind,
                group,
                added:
                    group === CUSTOM ||
                    isNewQuestion(subject) ||
                    isExtra(kind, value),
            };
        });

/** A kind of tentacle at its other distance. */
const otherOf = (kind: string, name: string) => {
    const other =
        levelOfTentacle(kind) === "near" ? ("far" as const) : ("near" as const);
    return {
        subject: otherSubject(kind),
        short: name,
        name: `${name} within the ${other === "far" ? "large" : "small"} distance`,
        other,
    };
};

/** Everything which can be switched on or off by itself. */
export const QUESTION_CHOICES: QuestionChoice[] = [
    ...placeChoices("matching"),
    ...placeChoices("measuring"),
    ...METRIC_IDS.map((id) => ({
        subject: `weather:${id}`,
        name: METRICS[id].name,
        kind: "weather" as const,
        group: "Weather",
        added: true,
    })),
    ...CATEGORIES.tentacles.map(({ group, name, value }) => ({
        subject: subjectOfPlace("tentacles", value),
        name,
        kind: "tentacles" as const,
        group,
        added: group === CUSTOM,
    })),
    ...CATEGORIES.tentacles
        .filter(({ group }) => group !== CUSTOM)
        .map(({ group, name, value }) => ({
            ...otherOf(value, name),
            kind: "tentacles" as const,
            group,
            added: true,
        })),
];

/** Every custom question, which also have one switch for all. */
export const CUSTOM_CHOICES = QUESTION_CHOICES.filter(
    (x) => x.group === CUSTOM,
);

/** Radar and thermometer as a whole. */
const WHOLE = ["radius", "thermometer"];

const DIVISION_CHOICES = QUESTION_CHOICES.filter((x) =>
    DIVISIONS.includes(x.subject.split(":")[1]),
);

/** One level of a division, which only counts while its question is on. */
export const LEVEL_CHOICES = DIVISION_CHOICES.flatMap((question) =>
    LEVELS.map((level) => ({
        ...question,
        subject: `${question.subject}:${level}`,
        name: `${question.name}, level ${level}`,
        question: question.subject,
        level,
    })),
);

/** Everything `picks` can hold. */
const SWITCHED = [
    ...QUESTION_CHOICES.map((x) => x.subject),
    ...LEVEL_CHOICES.map((x) => x.subject),
    ...WHOLE,
    LENGTH_COMPARE,
];

export const choicesOf = (kind: QuestionKind) =>
    QUESTION_CHOICES.filter((x) => x.kind === kind);

/* The regional game */

export interface RegionalChoice {
    subject: string;
    name: string;
    kind: CategoryKind | "photo";
}

/** What a pack brings and what it leaves out, each with a switch. */
export const regionalChoices = (
    pack: AreaPack,
): { added: RegionalChoice[]; left: RegionalChoice[] } => {
    const usual = (subjects: string[] = []) =>
        subjects.flatMap(
            (subject) =>
                QUESTION_CHOICES.find((x) => x.subject === subject) ?? [],
        ) as RegionalChoice[];
    return {
        added: [
            ...(pack.questions ?? []).flatMap(({ id, kinds }) =>
                kinds.map(
                    ({ kind }): RegionalChoice => ({
                        subject: `${kind}:${id}`,
                        name: findCategory(kind, `local:${id}`).name,
                        kind,
                    }),
                ),
            ),
            ...usual(pack.swapsIn),
            ...packPhotos(pack).map(
                ({ id, name }): RegionalChoice => ({
                    subject: photoSubject(id),
                    name,
                    kind: "photo",
                }),
            ),
        ],
        left: usual(pack.swapsOut),
    };
};

/** Those made for the place, by the name they have among others of the kind. */
export const localChoices = (pack: AreaPack) => [
    ...(pack.questions ?? []).flatMap(({ id, plural, kinds }) =>
        kinds.map(({ kind, reach }) => ({
            subject: `${kind}:${id}`,
            kind: kind as RegionalChoice["kind"],
            name: reach ? plural : findCategory(kind, `local:${id}`).name,
            level: reach ? levelOfTentacle(`local:${id}`) : undefined,
        })),
    ),
    ...packPhotos(pack).map(({ id, name }) => ({
        subject: photoSubject(id),
        kind: "photo" as const,
        name,
        level: undefined,
    })),
];

/** The tentacles made for the place, at their other distance. */
export const otherLocalChoices = (pack: AreaPack) =>
    (pack.questions ?? [])
        .filter((x) => x.kinds.some((y) => y.kind === "tentacles"))
        .map(({ id, plural }) => ({
            ...otherOf(`local:${id}`, plural),
            kind: "tentacles" as const,
        }));

/* What is chosen. The regional game is no part of it: its switches are apart */

type QuestionRules = Pick<
    HouseRules,
    "picks" | "extras" | "measuring" | "regional"
>;

/** The tentacles of one reach. */
export const tentaclesOf = (reach: "near" | "far") =>
    choicesOf("tentacles").filter(({ subject }) =>
        TENTACLE_KINDS[reach].some((x) => subject === `tentacles:${x}`),
    );

/** Those which can also be asked at this distance, which they have not at first. */
export const othersOf = (reach: "near" | "far") =>
    choicesOf("tentacles").filter((x) => x.other === reach);

/** Those whose answer is not as in a standard game. */
export const changedChoices = (rules: QuestionRules) =>
    [...QUESTION_CHOICES, ...LEVEL_CHOICES].filter(
        ({ subject }) =>
            isAsked(subject, withoutRegion(rules)) !== isAsked(subject, {}),
    );

/**
 * The rules after switching a question: in the regional game for one it
 * decides about, else as everywhere.
 */
export const switchQuestion = (
    subject: string,
    on: boolean,
    rules: Pick<HouseRules, "picks" | "extras" | "regional">,
): Pick<HouseRules, "picks" | "regional"> => {
    const pack = regionOf(subject, rules);
    return pack
        ? pickRegional(rules, pack, [subject], on)
        : pickQuestions([subject], on, rules);
};

/** `picks` after switching some; only what differs from the usual is kept. */
export const pickQuestions = (
    subjects: string[],
    on: boolean,
    rules: Pick<HouseRules, "picks" | "extras">,
): Pick<HouseRules, "picks"> => {
    const picks = { ...rules.picks };
    for (const subject of subjects) {
        delete picks[subject];
        if (isAsked(subject, { extras: rules.extras }) !== on) {
            picks[subject] = on;
        }
    }
    return { picks: Object.keys(picks).length ? picks : undefined };
};

/** One kind as in a standard game again; the others stay as they are. */
export const standardQuestions = (
    kind: QuestionKind,
    rules: Pick<HouseRules, "picks" | "extras" | "regional">,
): Pick<HouseRules, "picks" | "extras"> => {
    const others = withoutRegion(rules);
    const on = SWITCHED.filter((x) =>
        isAsked(x, x.startsWith(`${kind}:`) ? {} : others),
    );
    const off = SWITCHED.filter((x) => !on.includes(x));
    return {
        extras: undefined,
        ...pickQuestions(on, true, pickQuestions(off, false, {})),
    };
};

/** Picks which change something: "+weather:wind", "-matching:sea". */
export const pickCodes = (all: QuestionRules) => {
    const rules = withoutRegion(all);
    return SWITCHED.filter(
        (x) => isAsked(x, rules) !== isAsked(x, { extras: rules.extras }),
    ).map((x) => `${isAsked(x, rules) ? "+" : "-"}${x}`);
};

/* Rules which are on or off, beside the list of questions */

export const SWITCHES = {
    xLevels: {
        name: "Large divisions only",
        hint: "The first four levels, such as country and state. No districts below them",
    },
    xOnce: {
        name: "No question twice",
        hint: "Until all others of its category were asked",
    },
    xNo: {
        name: "More cards for a “no”",
        hint: "Matching, radar and thermometer: draw 2, keep 1. For a “no”: draw 4, keep 2",
    },
    xVeto: {
        name: "Hiders start with a veto",
        hint: "One from the deck. With cards in the app it is in their hand at once",
    },
    xCurses: {
        name: "Curses of the expert expansion",
        hint: "12 of them, such as Bermuda Triangle and Pocketwatch",
    },
} as const satisfies Partial<
    Record<keyof HouseRules, { name: string; hint: string }>
>;
export type SwitchId = keyof typeof SWITCHES;

/** Choices between the usual list and another one. */
export const LISTS = {
    xRadar: { name: "Radar sizes", other: "the short list" },
    xThermometer: { name: "Thermometer sizes", other: "the short list" },
    xPhotos: { name: "Photo questions", other: "the other 20" },
} as const satisfies Partial<
    Record<keyof HouseRules, { name: string; other: string }>
>;
export type ListId = keyof typeof LISTS;

/* Standard, Expert and Common */

export type Preset = "standard" | "expert" | "common";
export const PRESET_NAMES: Record<Preset, string> = {
    standard: "Standard",
    expert: "Expert",
    common: "Common",
};

/** The matching questions of an expert game. */
const EXPERT_MATCHING = [
    "elevation",
    "landmass",
    "ecoregion",
    "sea",
    "foreign-country",
    "airport",
    "same-line",
    "zone",
    "degree-lat",
    "degree-lng",
    "major-city",
    "park",
    "zoo-aquarium",
    "golf_course",
    "museum",
    "cinema",
    "hospital",
    "library",
].map((x) => `matching:${x}`);

const expertPicks = () => {
    const matching = choicesOf("matching")
        .filter((x) => x.group !== CUSTOM)
        .map((x) => x.subject);
    const off = [
        ...matching.filter((x) => !EXPERT_MATCHING.includes(x)),
        ...CUSTOM_CHOICES.map((x) => x.subject),
    ];
    const on = [
        ...EXPERT_MATCHING,
        ...choicesOf("weather").map((x) => x.subject),
    ];
    return pickQuestions(on, true, pickQuestions(off, false, {})).picks;
};

/** What a set decides; all else is how you play, and stays as it is. */
const DECIDED: Partial<HouseRules> = {
    picks: undefined,
    extras: undefined,
    measuring: undefined,
    xLevels: undefined,
    xRadar: undefined,
    xThermometer: undefined,
    xPhotos: undefined,
    xOnce: undefined,
    xNo: undefined,
    xVeto: undefined,
    xCurses: undefined,
    distances: undefined,
    freeRadar: undefined,
    freeThermometer: undefined,
    longRadars: undefined,
    tentacles: undefined,
    tentacleNear: undefined,
    tentacleFar: undefined,
    smallTentacles: undefined,
    minutes: undefined,
    photoMinutes: undefined,
    clockStops: undefined,
    noCards: undefined,
    lateResume: undefined,
    queueGap: undefined,
    paste: undefined,
    randomizeSame: undefined,
    randomizeTime: undefined,
    veto: "block",
};

/** Where the common rules differ from the book, in any edition of it. */
const BY_THE_BOOK: Partial<HouseRules> = {
    noCards: true,
    lateResume: false,
    queueGap: false,
    randomizeSame: false,
    longRadars: true,
};

/** The rulebook as printed: only its questions, and a veto costs double. */
const STANDARD = (): Partial<HouseRules> => ({
    ...BY_THE_BOOK,
    veto: "again",
    extras: false,
    ...pickQuestions(
        [
            ...QUESTION_CHOICES.filter((x) => x.added).map((x) => x.subject),
            LENGTH_COMPARE,
        ],
        false,
        { extras: false },
    ),
});

const EXPERT = (): Partial<HouseRules> => ({
    ...BY_THE_BOOK,
    picks: expertPicks(),
    measuring: false,
    tentacles: "none",
    xLevels: true,
    xRadar: true,
    xThermometer: true,
    xPhotos: true,
    xOnce: true,
    xNo: true,
    xVeto: true,
    xCurses: true,
});

/** The rules after choosing a set. Own photo questions stay, switched off. */
export const withPreset = (rules: HouseRules, preset: Preset): HouseRules => {
    const custom = rules.photos?.custom;
    const next = {
        ...rules,
        ...DECIDED,
        ...(preset === "expert" && EXPERT()),
        ...(preset === "standard" && STANDARD()),
        photos: custom?.length
            ? {
                  picked: Object.fromEntries(custom.map((x) => [x.id, false])),
                  custom,
              }
            : undefined,
    } as HouseRules;
    return Object.fromEntries(
        Object.entries(next).filter(([, value]) => value !== undefined),
    ) as unknown as HouseRules;
};

/** All a set decides in one text, however it was written down. */
const decided = (all: HouseRules, size: GameSize) => {
    const rules = withoutRegion(all);
    const level = tentacleLevel(size, rules);
    const tentacles = tentacleOffers(size, rules).map((x) => x.subject);
    const list = (kind: "radius" | "thermometer") =>
        rules.distances?.[kind]?.map(kilometers) ?? null;
    return JSON.stringify([
        QUESTION_CHOICES.map(
            (x) =>
                (x.kind !== "measuring" || rules.measuring !== false) &&
                // Only within the level
                (x.kind !== "tentacles" ||
                    tentacles.includes(x.subject) ||
                    (x.group === CUSTOM && level !== "none")) &&
                isAsked(x.subject, rules),
        ),
        WHOLE.map((x) => isAsked(x, rules)),
        LEVEL_CHOICES.map(
            (x) =>
                (x.kind === "measuring" && rules.measuring === false) ||
                !isAsked(x.question, rules) ||
                isAsked(x.subject, rules),
        ),
        // Only counts for a question which can be asked
        !isAsked("matching:same-length-station", rules) ||
            isAsked(LENGTH_COMPARE, rules),
        !!rules.xLevels,
        !!rules.xRadar,
        !!rules.xThermometer,
        !!rules.xOnce,
        !!rules.xNo,
        !!rules.xVeto,
        !!rules.xCurses,
        list("radius"),
        list("thermometer"),
        freeDistance("radius", rules),
        freeDistance("thermometer", rules),
        !!rules.longRadars,
        level,
        level !== "none" && [rules.tentacleNear, rules.tentacleFar],
        photosInPlay(size, rules.photos, rules.xPhotos, rules).map((x) => x.id),
        rules.minutes ?? null,
        rules.photoMinutes ?? null,
        rules.clockStops !== false,
        rules.noCards === true,
        rules.lateResume !== false,
        rules.queueGap !== false,
        !!rules.paste,
        rules.veto,
        rules.randomizeSame !== false,
        rules.randomizeTime ?? "new",
    ]);
};

/** Which of them is played; null for rules of your own. */
export const presetOf = (rules: HouseRules, size: GameSize): Preset | null => {
    const now = decided(rules, size);
    return (
        (["common", "standard", "expert"] as const).find(
            (x) => decided(withPreset(rules, x), size) === now,
        ) ?? null
    );
};
