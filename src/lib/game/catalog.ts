/** Every question of the book, and how far each one is used up this round. */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import _ from "lodash";

import {
    askedLine,
    categoriesOf,
    type CategoryKind,
    findCategory,
} from "@/components/cards/categories";
import { defaultZoneLevel, levelsAt as packLevelsAt } from "@/lib/areas";
import { mapGeoJSON, mapGeoLocation, polyGeoJSON } from "@/lib/context";
import {
    type Distance,
    type Edition,
    edition,
    formatDistance,
    type GameSize,
} from "@/lib/edition";
import { QUESTION_LABELS } from "@/lib/questionStyle";
import { METRIC_IDS, METRICS } from "@/maps/weather";

import { bannedBy, freeRadars } from "./curseEffects";
import { pickIndex, randomSeed } from "./drawPick";
import { usedUp } from "./expert";
import {
    asks,
    curses,
    gameClock,
    gameNow,
    houseRules,
    replies,
    sizeNow,
} from "./ledger";
import {
    type Ask,
    type Blocked,
    formatClock,
    type HouseRules,
    isVetoed,
    type PhotoSettings,
    type Reply,
    timeLeft,
    timesAsked,
} from "./model";
import { photosInPlay } from "./photoRules";
import { regionHere } from "./regionalGame";
import { timeText } from "./rests";
import {
    type AskType,
    distanceProblem,
    type DistanceType,
    DIVISIONS,
    isAsked,
    LEVELS,
    measure,
    offeredDistances,
    sortedDistances,
    subjectOfPlace,
    tentacleDistances,
    tentacleOffers,
} from "./rules";

export interface Entry {
    /** As in `subjectOf`, or "photo:<id>". */
    subject: string;
    type: AskType;
    /** "Radar 500 m". */
    label: string;
    /** Without the type, for lists under a heading. */
    name: string;
    /** The tile of the category grid. */
    value?: string;
    /** Admin level, for questions about divisions. */
    level?: number;
    distance?: Distance;
}

export interface QuestionState {
    status: "open" | "asked" | "vetoed";
    times: number;
    /** What asking it (again) costs: how often the hiders draw. */
    cost: number;
    /** May not be asked any more in this round. */
    blocked: boolean;
    /** The curse which keeps it from being asked. */
    curse?: string;
}

export type Listed = Entry & { state: QuestionState };

export interface Asked {
    asks: Ask[];
    replies: Reply[];
    rules: HouseRules;
    /** Held back replies count from their reveal. */
    now: number;
}

const levelsAt = (at?: { lat: number; lng: number }) =>
    (at && packLevelsAt(at.lat, at.lng)?.map((x) => x.level)) ?? LEVELS;

/** The levels at a place for the switches, whatever is switched. */
export const levelsToSwitch = (
    at: { lat: number; lng: number } | undefined,
    rules: Pick<HouseRules, "xLevels">,
) =>
    // By house rule only the first four
    levelsAt(at).slice(0, rules.xLevels ? 4 : undefined);

/** The levels at which a question about divisions can be asked. */
export const levelsInPlay = (
    kind: CategoryKind,
    value: string,
    at: { lat: number; lng: number } | undefined,
    rules: HouseRules,
) =>
    levelsToSwitch(at, rules).filter((level) =>
        isAsked(`${subjectOfPlace(kind, value)}:${level}`, rules),
    );

/** The level to start with: the usual one, else the nearest in play. */
export const startLevel = <T extends number>(
    kind: CategoryKind,
    value: string,
    at: { lat: number; lng: number },
    elsewhere: T,
) => {
    const usual = defaultZoneLevel(at.lat, at.lng, elsewhere);
    const all = levelsInPlay(kind, value, at, houseRules.get());
    return (_.minBy(all, (x) => Math.abs(x - usual)) ?? usual) as T;
};

const distances = (
    type: "radius" | "thermometer",
    list: readonly Distance[],
): Entry[] =>
    list.map((distance) => ({
        type,
        distance,
        subject: `${type}:${measure(distance)}`,
        label: `${QUESTION_LABELS[type]} ${formatDistance(distance)}`,
        name: formatDistance(distance),
    }));

const tentacles = (
    edition: Edition,
    size: GameSize,
    rules: HouseRules,
): Entry[] => {
    const all = tentacleDistances(edition, rules);
    const categories = categoriesOf("tentacles", rules);
    const ordered = _.sortBy(
        // Both distances can be set to the same
        _.uniqBy(
            tentacleOffers(size, rules),
            ({ kind, reach }) => `${kind} ${measure(all[reach])}`,
        ),
        ({ kind }) => categories.findIndex((c) => c.value === kind),
    );
    return ordered.map(({ kind, reach: level, subject }) => {
        const c = findCategory("tentacles", kind);
        const reach = all[level];
        const within = `within ${formatDistance(reach)}`;
        return {
            type: "tentacles",
            value: c.value,
            distance: reach,
            subject,
            // The one which was asked, and the entry of a list
            label: `${c.line} ${within}`,
            name: `${c.name} ${within}`,
        };
    });
};

const places = (
    kind: Exclude<CategoryKind, "tentacles">,
    at: { lat: number; lng: number } | undefined,
    rules: HouseRules,
): Entry[] =>
    categoriesOf(kind, rules)
        .filter((c) => c.group !== "Custom")
        .flatMap((c) => {
            const base = subjectOfPlace(kind, c.value);
            const entry = (subject: string, name: string, level?: number) => ({
                type: kind,
                value: c.value as string,
                level,
                subject,
                label: `${QUESTION_LABELS[kind]}: ${name}`,
                name,
            });
            if (!DIVISIONS.includes(c.value)) return [entry(base, c.name)];
            return levelsInPlay(kind, c.value, at, rules).map((level) =>
                entry(
                    `${base}:${level}`,
                    askedLine(kind, {
                        type: c.value,
                        lat: at?.lat ?? 0,
                        lng: at?.lng ?? 0,
                        cat: { adminLevel: level },
                    })!,
                    level,
                ),
            );
        });

const weather = (): Entry[] =>
    METRIC_IDS.map((metric) => ({
        type: "weather",
        value: metric,
        subject: `weather:${metric}`,
        label: `${QUESTION_LABELS.weather}: ${METRICS[metric].name}`,
        name: METRICS[metric].name,
    }));

export const catalog = (
    edition: Edition,
    size: GameSize,
    /** Decides which admin divisions there are. */
    at?: { lat: number; lng: number },
    photos?: PhotoSettings,
    rules: HouseRules = { veto: "block" },
): Entry[] => [
    ...distances("radius", offeredDistances("radius", edition, size, rules)),
    ...distances(
        "thermometer",
        offeredDistances("thermometer", edition, size, rules),
    ),
    ...tentacles(edition, size, rules),
    ...places("matching", at, rules),
    ...(rules.measuring === false ? [] : places("measuring", at, rules)),
    ...weather().filter((x) => isAsked(x.subject, rules)),
    ...photosInPlay(size, photos, rules.xPhotos, rules).map(
        (rule): Entry => ({
            type: "photo",
            subject: `photo:${rule.id}`,
            label: `Photo: ${rule.name}`,
            name: rule.name,
        }),
    ),
];

const OWN = /^(radius|thermometer):([\d.]+)(miles|kilometers)$/;

/**
 * With a row for every distance which was asked and is not listed, among the
 * others of its kind by length.
 */
export const withAsked = (entries: Entry[], asked: Ask[]): Entry[] => {
    const own = asked.flatMap((ask) => {
        const found = OWN.exec(ask.subject);
        return found
            ? [
                  {
                      type: found[1] as DistanceType,
                      distance: {
                          value: Number(found[2]),
                          unit: found[3] as Distance["unit"],
                      },
                  },
              ]
            : [];
    });
    return (["radius", "thermometer"] as const)
        .flatMap((type) =>
            distances(
                type,
                sortedDistances(
                    [...own, ...entries]
                        .filter((x) => x.type === type)
                        .map((x) => x.distance!),
                ),
            ),
        )
        .concat(
            entries.filter(
                (x) => x.type !== "radius" && x.type !== "thermometer",
            ),
        );
};

/** How far apart two places of the game area can be, in km. */
export const areaWidthKm = () => {
    const area = mapGeoJSON.get() ?? polyGeoJSON.get();
    if (!area?.features.length) return Infinity;
    const [west, south, east, north] = turf.bbox(area);
    return turf.distance([west, south], [east, north], {
        units: "kilometers",
    });
};

/** Why this distance cannot be asked in the game of now; null when it can. */
export const problemOf = (
    type: DistanceType,
    wanted: Distance,
    edition: Edition,
) =>
    distanceProblem(type, wanted, {
        edition,
        size: sizeNow.get(),
        rules: houseRules.get(),
        areaKm: areaWidthKm(),
    });

/** The same for a listed question; null for those without a distance. */
export const entryProblem = (entry: Entry, edition: Edition) =>
    entry.type === "radius" || entry.type === "thermometer"
        ? problemOf(entry.type, entry.distance!, edition)
        : null;

/**
 * A point of the game area which is the same on every phone. A drawn or
 * ready-made area leaves the place chosen before it as it was.
 */
export const gameMiddle = () => {
    const area = polyGeoJSON.get();
    if (!area?.features.length) {
        const [lat, lng] = mapGeoLocation.get().geometry.coordinates;
        return { lat, lng };
    }
    const [lng, lat] = turf.pointOnFeature(area as any).geometry.coordinates;
    return { lat, lng };
};

/** What the book holds of each category in this game, kept while it is so. */
let bookOf: { key: unknown[]; subjects: Map<AskType, string[]> } | null = null;

const expertBook = (type: AskType, rules: HouseRules) => {
    const chosen = edition.get() ?? "metric";
    const place = mapGeoLocation.get();
    const key = [
        chosen,
        sizeNow.get(),
        rules,
        place,
        mapGeoJSON.get(),
        polyGeoJSON.get(),
        rules.regional && regionHere.get(),
    ];
    if (!bookOf || bookOf.key.some((x, i) => x !== key[i])) {
        const subjects = new Map<AskType, string[]>();
        for (const entry of catalog(
            chosen,
            sizeNow.get(),
            gameMiddle(),
            rules.photos,
            rules,
        )) {
            if (entryProblem(entry, chosen)) continue;
            const list = subjects.get(entry.type) ?? [];
            subjects.set(entry.type, [...list, entry.subject]);
        }
        bookOf = { key, subjects };
    }
    return bookOf.subjects.get(type) ?? [];
};

/** By house rule: asked already, and others of its category are still open. */
const isUsed = (subject: string, asked: Ask[], known: Reply[]) => {
    const rules = houseRules.get();
    if (!rules.xOnce) return false;
    const type = subject.split(":")[0] as AskType;
    if (type === "radius" && freeRadars()) return false;
    return usedUp(
        type,
        asked,
        known,
        expertBook(type, rules),
        rules.veto === "block",
    ).has(subject);
};

/** Whether the house rules keep it from being asked now. */
export const isOut = (subject: string) =>
    isVetoed(subject, asks.get(), replies.get(), houseRules.get()) ||
    isUsed(subject, asks.get(), replies.get());

export const stateOf = (
    subject: string,
    { asks, replies, rules, now }: Asked,
): QuestionState => {
    const known = replies.filter((r) => r.revealAt <= now);
    const times = timesAsked(subject, asks, known);
    const vetoed = isVetoed(subject, asks, known, { veto: "block" });
    const curse = bannedBy(subject);
    if (curse) {
        return {
            status: "vetoed",
            times,
            cost: times + 1,
            blocked: true,
            curse,
        };
    }
    if (rules.xOnce) {
        const used = isUsed(subject, asks, known);
        return {
            status: used ? "asked" : "open",
            times: 0,
            cost: 1,
            blocked: used,
        };
    }
    return {
        status: vetoed ? "vetoed" : times > 0 ? "asked" : "open",
        times,
        cost: times + 1,
        blocked: isVetoed(subject, asks, known, rules),
    };
};

export const listQuestions = (entries: Entry[], game: Asked): Listed[] =>
    entries.map((entry) => ({
        ...entry,
        state: stateOf(entry.subject, game),
    }));

const RANK = { open: 0, asked: 1, vetoed: 2 };

/** Open ones first, otherwise in the order given. */
export const openFirst = <T>(list: T[], stateFor: (item: T) => QuestionState) =>
    [...list].sort(
        (a, b) => RANK[stateFor(a).status] - RANK[stateFor(b).status],
    );

/** For a tile which stands for several questions: the best of them. */
export const bestOf = (states: QuestionState[]) =>
    openFirst(
        [...states].sort(
            (a, b) => Number(a.blocked) - Number(b.blocked) || a.cost - b.cost,
        ),
        (x) => x,
    )[0];

/** What to say beside a question; empty while it is open. */
export const stateText = (state: QuestionState) => {
    if (state.curse) return "Cursed off";
    if (state.status === "open") return "";
    if (state.blocked) return state.status === "asked" ? "Asked" : "Vetoed";
    const word = state.status === "vetoed" ? "Vetoed" : "Asked";
    return `${word}, again costs ${state.cost}x`;
};

/**
 * One of the open questions of a type, for Randomize; each has the same chance,
 * and the same seed gives the same one.
 */
export const drawRandom = <T extends Listed>(
    type: AskType,
    states: T[],
    seed = randomSeed(),
): T | undefined => {
    const open = states.filter(
        (x) => x.type === type && x.state.status === "open",
    );
    return open.length ? open[pickIndex(seed, open.length)] : undefined;
};

const afterText = (number: number) => `after question ${number}`;

/** The submit button while asking is not possible. */
export const askWhen = (blocked: Blocked, number = 0) => {
    switch (blocked.why) {
        case "hiding":
            return "Ask when the hiding time ends";
        case "hold":
            return `Ask after the curse${blocked.count ? "s" : ""}`;
        case "paused":
            return "Ask when the game resumes";
        case "waiting":
            return `Ask ${afterText(number)}`;
        case "found":
            return "The round is over";
    }
};

/** What keeps the seekers from asking. */
export const reasonText = (blocked: Blocked, now: number, number: number) => {
    switch (blocked.why) {
        case "hiding":
            return `Hiding time, ${formatClock(timeLeft(blocked.until, now, gameClock.get()))} left`;
        case "hold":
            return `${blocked.count ? `${blocked.count} curses block questions` : blocked.label === "Curse" ? "Curse" : `Curse: ${blocked.label}`}, ${
                blocked.until === null
                    ? "until lifted"
                    : `${formatClock(timeLeft(blocked.until, now, gameClock.get()))} left`
            }`;
        case "paused":
            return `${blocked.rest ? "Rest" : "Game paused"}${blocked.until ? ` until ${timeText(blocked.until)}` : ""}`;
        case "found":
            return "The round is over";
        case "waiting":
            return `Waiting for question ${number}`;
    }
};

/** When a waiting question will go out. */
export const queuedText = (
    blocked: Blocked | null,
    now: number,
    number = 0,
) => {
    if (!blocked) return "Asking now";
    if (blocked.why === "found") return "The round is over";
    const when =
        blocked.why === "waiting"
            ? afterText(number)
            : blocked.why === "paused"
              ? "when the game resumes"
              : blocked.until === null
                ? `as soon as the ${"count" in blocked && blocked.count ? "curses are" : "curse is"} lifted`
                : `in ${formatClock(timeLeft(blocked.until, now, gameClock.get()))}`;
    return `Asked automatically ${when}`;
};

/** What has been asked, for `stateOf`. */
export const useAsked = (): Asked => {
    // Some curses keep questions from being asked, and a region has its own
    useStore(curses);
    useStore(regionHere);
    return {
        asks: useStore(asks),
        replies: useStore(replies),
        rules: useStore(houseRules),
        now: gameNow(),
    };
};
