/** Every question of the book, and how far each one is used up this round. */
import { useStore } from "@nanostores/react";

import {
    askedLine,
    CATEGORIES,
    type CategoryKind,
} from "@/components/cards/categories";
import {
    type Distance,
    type Edition,
    EDITIONS,
    formatDistance,
    type GameSize,
    tentacleDistance,
} from "@/lib/edition";
import { QUESTION_LABELS } from "@/lib/questionStyle";
import { inLuxembourg, LUXEMBOURG_LEVELS } from "@/maps/luxembourg";
import type { APILocations } from "@/maps/schema";

import { asks, gameNow, houseRules, replies } from "./ledger";
import {
    type Ask,
    type Blocked,
    formatClock,
    type HouseRules,
    isVetoed,
    type Reply,
    timesAsked,
} from "./model";
import { PHOTO_RULES } from "./photoRules";
import {
    type AskType,
    CARDS,
    DIVISIONS,
    thermometerDistances,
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
    at && inLuxembourg(at.lat, at.lng)
        ? LUXEMBOURG_LEVELS.map((x) => x.level)
        : [2, 3, 4, 5, 6, 7, 8, 9, 10];

/** As `subjectOf` writes distances. */
const measure = ({ value, unit }: Distance) =>
    unit === "meters" ? `${value / 1000}kilometers` : `${value}${unit}`;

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

const tentacles = (edition: Edition): Entry[] =>
    CATEGORIES.tentacles
        .filter((c) => c.group !== "Custom")
        .map((c) => {
            const reach = tentacleDistance(edition, c.value as APILocations);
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

const places = (
    kind: Exclude<CategoryKind, "tentacles">,
    at?: { lat: number; lng: number },
): Entry[] =>
    CATEGORIES[kind]
        .filter((c) => c.group !== "Old" && c.group !== "Custom")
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
): Entry[] => [
    ...distances("radius", EDITIONS[edition].radar),
    ...distances("thermometer", thermometerDistances(edition, size)),
    ...(size === "small" ? [] : tentacles(edition)),
    ...places("matching", at),
    ...places("measuring", at),
    ...PHOTO_RULES.filter((rule) => rule.sizes.includes(size)).map(
        (rule): Entry => ({
            type: "photo",
            subject: `photo:${rule.id}`,
            label: `Photo: ${rule.name}`,
            name: rule.name,
        }),
    ),
];

export const stateOf = (
    subject: string,
    { asks, replies, rules, now }: Asked,
): QuestionState => {
    const known = replies.filter((r) => r.revealAt <= now);
    const times = timesAsked(subject, asks, known);
    const vetoed = isVetoed(subject, asks, known, { veto: "block" });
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
    if (state.status === "open") return "";
    if (state.blocked) return "Vetoed";
    const word = state.status === "vetoed" ? "Vetoed" : "Asked";
    return `${word}, again costs ${state.cost}x`;
};

export const cardLine = (type: AskType) =>
    `Hiders draw ${CARDS[type].draw}, keep ${CARDS[type].keep}`;

/** By chance one of the open questions of a type; for Randomize. */
export const drawRandom = (
    type: AskType,
    states: Listed[],
    except: string,
    random = Math.random,
): Listed | undefined => {
    const open = states.filter(
        (x) =>
            x.type === type &&
            x.subject !== except &&
            x.state.status === "open",
    );
    return open[Math.floor(random() * open.length)];
};

const afterText = (number: number) =>
    number ? `after question ${number}` : "after the photo question";

/** The submit button while asking is not possible. */
export const askWhen = (blocked: Blocked, number = 0) => {
    switch (blocked.why) {
        case "hiding":
            return "Ask when the hiding time ends";
        case "hold":
            return "Ask after the curse";
        case "paused":
            return "Ask when the game resumes";
        case "waiting":
            return `Ask ${afterText(number)}`;
        case "found":
            return "The round is over";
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
                ? "as soon as the curse is lifted"
                : `in ${formatClock(blocked.until - now)}`;
    return `Asked automatically ${when}`;
};

/** What has been asked, for `stateOf`. */
export const useAsked = (): Asked => ({
    asks: useStore(asks),
    replies: useStore(replies),
    rules: useStore(houseRules),
    now: gameNow(),
});
