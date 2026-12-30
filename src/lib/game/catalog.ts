/** Every question of the book, and how far each one is used up this round. */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";

import {
    askedLine,
    CATEGORIES,
    type CategoryKind,
} from "@/components/cards/categories";
import { levelsAt as packLevelsAt } from "@/lib/areas";
import { mapGeoJSON, polyGeoJSON } from "@/lib/context";
import {
    type Distance,
    type Edition,
    formatDistance,
    type GameSize,
} from "@/lib/edition";
import { QUESTION_LABELS } from "@/lib/questionStyle";
import type { TentacleKind } from "@/maps/schema";

import { bannedBy } from "./curseEffects";
import { pickIndex, randomSeed } from "./drawPick";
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
import { timeText } from "./rests";
import {
    type AskType,
    CARDS,
    distanceProblem,
    type DistanceType,
    DIVISIONS,
    hasExtras,
    isExtra,
    measure,
    offeredDistances,
    sortedDistances,
    tentacleDistance,
    tentacleKinds,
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
    (at && packLevelsAt(at.lat, at.lng)?.map((x) => x.level)) ?? [
        2, 3, 4, 5, 6, 7, 8, 9, 10,
    ];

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
    const kinds = tentacleKinds(size, rules);
    return CATEGORIES.tentacles
        .filter((c) => kinds.includes(c.value as TentacleKind))
        .map((c) => {
            const reach = tentacleDistance(
                edition,
                c.value as TentacleKind,
                size,
                rules,
            );
            const name = `${c.name} within ${formatDistance(reach)}`;
            return {
                type: "tentacles",
                value: c.value,
                distance: reach,
                subject: `tentacles:${c.value}`,
                label: name,
                name,
            };
        });
};

const places = (
    kind: Exclude<CategoryKind, "tentacles">,
    at: { lat: number; lng: number } | undefined,
    rules: HouseRules,
): Entry[] =>
    CATEGORIES[kind]
        .filter(
            (c) =>
                c.group !== "Old" &&
                c.group !== "Custom" &&
                (hasExtras(rules) || !isExtra(kind, c.value)),
        )
        .flatMap((c) => {
            const base = `${kind}:${c.value.replace(/-full$/, "")}`;
            const entry = (subject: string, name: string, level?: number) => ({
                type: kind,
                value: c.value as string,
                level,
                subject,
                label: `${QUESTION_LABELS[kind]}: ${name}`,
                name,
            });
            if (!DIVISIONS.includes(c.value)) return [entry(base, c.name)];
            return levelsAt(at).map((level) =>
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
    ...places("measuring", at, rules),
    ...photosInPlay(size, photos).map(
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
    if (state.blocked) return "Vetoed";
    const word = state.status === "vetoed" ? "Vetoed" : "Asked";
    return `${word}, again costs ${state.cost}x`;
};

export const cardLine = (type: AskType) =>
    `Hiders draw ${CARDS[type].draw}, keep ${CARDS[type].keep}`;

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
    // Some curses keep questions from being asked
    useStore(curses);
    return {
        asks: useStore(asks),
        replies: useStore(replies),
        rules: useStore(houseRules),
        now: gameNow(),
    };
};
