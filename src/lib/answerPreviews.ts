import * as turf from "@turf/turf";
import { map } from "nanostores";
import { toast } from "react-toastify";

import { awayDrafts, makers } from "@/components/cards/holding";
import { noticeToast } from "@/components/game/NoticeToast";
import { UserX } from "@/components/icons";
import { isParked } from "@/lib/aim";
import {
    colorblindMode,
    focusedQuestion,
    questionColours,
} from "@/lib/appearance";
import {
    disabledStations,
    disregardedStations,
    hidingRadiusUnits,
    mapGeoJSON,
    questions,
    trainStations,
    updateQuestionData,
} from "@/lib/context";
import { closedKeys } from "@/lib/game/ledger";
import { hider, hidesLocation } from "@/lib/hider";
import { hiderAnswers } from "@/lib/hiderController";
import {
    mapOverlays,
    type Overlay,
    type OverlaySplit,
} from "@/lib/mapOverlays";
import { questionNumber } from "@/lib/numbering";
import { isPinMoving, movingPin } from "@/lib/pinMove";
import { questionCommand } from "@/lib/questionStatus";
import { type Pattern, questionStyle } from "@/lib/questionStyle";
import {
    areaText,
    offZoneMap,
    previewBasis,
    type SearchResult,
    searchState,
    shareText,
    stationSearch,
    zoneAnswers,
    zoneBasisOf,
} from "@/lib/searchStation";
import { busyFor } from "@/lib/share/drafting";
import { stageOf } from "@/lib/share/gameRoom";
import {
    answerUse,
    assumedBefore,
    type Assumption,
    chain,
    offerAnswer,
    planned,
    triedAnswers,
} from "@/lib/share/manualAnswers";
import {
    assumeAll,
    fittingStations,
    leftOut,
    scenario,
    scenarioOverlays,
    slicer,
    stationsIn,
    stationsLeft,
} from "@/lib/whatIf";
import { zoneRadius } from "@/lib/zoneRadius";
import {
    affectsArea,
    answerChoices,
    currentAnswerId,
    type PossibleAnswer,
    possibleAnswers,
} from "@/maps/answers";
import type { StationPlace } from "@/maps/api";
import {
    type Area,
    combineSoftly,
    computeQuestionArea,
    type MapArea,
} from "@/maps/engine";
import { findReference, type Reference } from "@/maps/reference";
import type { Question } from "@/maps/schema";

export interface AnswerPreview extends PossibleAnswer {
    /**
     * Share of the area left by all other questions, 0 to 1. In the endgame:
     * of what is left of the zone.
     */
    share: number;
    /** Stations left with this answer; null while unknown or in the endgame. */
    stations: number | null;
    /** Endgame: the ground area of the zone left with this answer. */
    squareMetres?: number;
    /** Endgame, about the station: whether it stays in with this answer. */
    fits?: boolean;
}

/**
 * Possible answers by question key, kept up to date for every visible
 * question that isn't answered yet, plus the focused one. Only the unanswered
 * ones are drawn on the map.
 */
export const answerPreviews = map<
    Record<
        number,
        | { state: "loading" }
        | { state: "error"; message: string }
        /** `updating`: from before a change, until the new ones are there. */
        | { state: "ready"; answers: AnswerPreview[]; updating?: boolean }
    >
>({});

const latestPick = new Map<number, number>();

/** Saves an answer, or removes it with null. */
export const pickAnswer = (
    questionKey: number,
    answerId: string | null,
): void => {
    const pick = (latestPick.get(questionKey) ?? 0) + 1;
    latestPick.set(questionKey, pick);

    if (answerId === null) {
        updateQuestionData(questionKey, { answered: false });
        return;
    }
    const save = (patch: Record<string, unknown>) =>
        updateQuestionData(questionKey, { ...patch, answered: true });

    const preview = answerPreviews.get()[questionKey];
    const known =
        preview?.state === "ready" && !preview.updating
            ? preview.answers.find((x) => x.id === answerId)
            : undefined;
    if (known) {
        save(known.patch);
        return;
    }

    const question = questions.get().find((q) => q.key === questionKey);
    if (!question) return;
    answerChoices(question)
        .then((choices) => {
            const choice = choices.find((x) => x.id === answerId);
            if (choice && latestPick.get(questionKey) === pick) {
                save(choice.patch);
            }
        })
        .catch((error) => {
            console.log(error);
            toast.error("Could not save the answer. Try again.", {
                toastId: "answer-error",
            });
        });
};

const DEBOUNCE = 150;

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const PATTERNS: Pattern[] = [
    "diagonal",
    "dots",
    "horizontal",
    "vertical",
    "grid",
    "zigzag",
    "checks",
];

/** Fields which change neither the choices nor their areas. */
const COSMETIC = [
    "color",
    "colorA",
    "colorB",
    "collapsed",
    "pinHidden",
    "pinLocked",
    "drag",
    "zoneName",
];
/** Fields holding the answer itself; previews cover all of them. */
const ANSWER = [
    "answered",
    "within",
    "warmer",
    "same",
    "lengthComparison",
    "none",
    "location",
    "hiderCloser",
    "higher",
];

const signatureOf = (question: Question, ignored: string[]) =>
    question.id +
    JSON.stringify(question.data, (field, value) =>
        ignored.includes(field) ? undefined : value,
    );

const assumptionText = ({ question, answerId }: Assumption) =>
    `${answerId}:${signatureOf(question, [...COSMETIC, ...ANSWER])}`;

/** What the real answers leave. One which fails to load restricts nothing. */
const answeredArea = async (
    answered: Question[],
    mapData: MapArea,
    signal: AbortSignal,
) => {
    const results = await Promise.allSettled(
        answered.map((q) => computeQuestionArea(q, mapData, signal)),
    );
    signal.throwIfAborted();
    return combineSoftly(
        mapData,
        results.flatMap((x) => (x.status === "fulfilled" ? [x.value] : [])),
        signal,
    );
};

const ids = new WeakMap<object, number>();
let nextId = 0;
const idOf = (value: object) => {
    if (!ids.has(value)) ids.set(value, ++nextId);
    return ids.get(value)!;
};

type Computed = Omit<AnswerPreview, "stations">;

/** In the endgame both sides see only what happens to that one zone. */
const inEndgame = () => !!stationSearch.get();

/** What a question on the map of one zone counts from. */
const basisInZone = (question: Question, place: StationPlace) => {
    const search = stationSearch.get();
    return search?.hider
        ? zoneBasisOf(question, hider.get())
        : previewBasis(
              question,
              place,
              search?.basis ?? {},
              zoneRadius.get(),
              hidingRadiusUnits.get(),
          );
};

/** The true answer on a hider's phone, to check a question by the map. */
const truthOf = (key: number) => {
    if (!hider.get().enabled || hidesLocation.get()) return null;
    const entry = hiderAnswers.get()[key];
    const answer =
        entry?.state === "ready" ? entry.answer : (entry?.previous ?? null);
    return answer?.status === "ok" ? answer : null;
};

/** "You are here: Inside", at the point the answer counts from. */
const hereMark = (
    truth: NonNullable<ReturnType<typeof truthOf>>,
): Overlay[] => {
    const { spot, station } = hider.get();
    const at = truth.basis === "spot" ? spot : station;
    if (!at) return [];
    const where = truth.basis === "spot" ? "You are here" : "Your station";
    return [
        {
            type: "point",
            kind: "person",
            id: "here",
            lat: at.lat,
            lng: at.lng,
            label: `${where}: ${truth.label}`,
            ...(truth.basis === "spot" && {
                player: { names: [], you: true, hider: true },
            }),
            permanent: true,
        },
    ];
};

/** How far a middle line goes, to cross the whole game area; kilometres. */
export const reachOf = (length: number) => {
    const area = mapGeoJSON.get() as MapArea | null;
    if (!area) return length;
    const [w, s, e, n] = turf.bbox(area);
    return Math.max(length, turf.distance([w, s], [e, n]));
};

/** The way travelled; where it turns colder is the edge of the areas. */
const middleLine = (
    question: Question & { id: "thermometer" },
): OverlaySplit => {
    const { latA, lngA, latB, lngB } = question.data;
    return {
        type: "split",
        id: `${question.key}:middle`,
        from: { lat: latA, lng: lngA },
        to: { lat: latB, lng: lngB },
        reach: 0,
    };
};

/** The same for every question, in the endgame or not. */
export const ANSWER_OPACITY = 0.2;
/** The largest area is tinted lightly, so streets stay readable. */
const LARGEST_OPACITY = 0.08;

/** Grey over what is not the true answer. */
const DIMMED = "#6B7280";

interface Entry {
    question: Question;
    /** Of other drafts, on which this one builds; as if answered. */
    before: { question: Question }[];
    signature: string;
    controller: AbortController;
    answers?: Computed[];
    /** On screen: kept from before the change until all of it is ready. */
    shown?: { answers: Computed[]; counts: (number | null)[] };
    updating?: boolean;
    counter?: AbortController;
    counted?: { key: string; values: (number | null)[] };
}

/** Cheap to tell from the stations alone, so each answer can be counted. */
const COUNTED_BY_NAME = new Set([
    "same-line",
    "same-mode",
    "same-first-letter-station",
    "same-length-station",
]);

/** How many stations each answer leaves; null where that takes too long. */
const countStations = async (
    {
        answers,
        question,
        before,
    }: Pick<Entry, "question" | "before"> & {
        answers: Computed[];
    },
    signal: AbortSignal,
): Promise<(number | null)[]> => {
    if (trainStations.get().length === 0) return answers.map(() => null);
    const asked = planned(question);
    const byArea = affectsArea(question);
    if (!byArea && !COUNTED_BY_NAME.has((question.data as any).type)) {
        return answers.map(() => null);
    }
    const zones = await fittingStations(
        stationsLeft(),
        before.map((x) => x.question),
        signal,
    );
    const counts: number[] = [];
    for (const { area, patch } of answers) {
        const near = await stationsIn(
            zones,
            area,
            [...(byArea ? [asked] : []), ...before.map((x) => x.question)],
            signal,
        );
        const left = byArea
            ? near
            : await fittingStations(
                  near,
                  [{ ...asked, data: { ...asked.data, ...patch } } as Question],
                  signal,
              );
        counts.push(left.length);
    }
    return counts;
};

const errorMessage = (error: unknown) =>
    error instanceof Error && error.message
        ? error.message
        : "Could not work out the answers. Try again.";

/** Starts keeping `answerPreviews` and `mapOverlays.answers` up to date. */
export const startAnswerPreviews = (): (() => void) => {
    const entries = new Map<number, Entry>();
    const references = new Map<
        number,
        {
            signature: string;
            controller: AbortController;
            found?: Reference | null;
        }
    >();
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** For a draft another seeker is changing. */
    let waiting: ReturnType<typeof setTimeout> | undefined;

    const visible = () =>
        questions
            .get()
            .filter(
                (q) =>
                    !q.data.hidden &&
                    !closedKeys.get().has(q.key) &&
                    !awayDrafts.get().has(q.key),
            );

    const drawAnswers = () => {
        const list = visible();
        const focus = focusedQuestion.get();
        const off = offZoneMap.get();
        const unanswered = list.filter(
            (q) => q.data.answered === false && !off.has(q.key),
        );
        const endgame = inEndgame();
        const found = searchState.get();
        const whole =
            found?.state === "ready" && found.remaining === found.zone
                ? "the whole zone"
                : "all that is left";
        // In the endgame a question just answered must not dim the next one
        const target =
            (endgame ? unanswered : list).find((q) => q.key === focus) ??
            // A new draft of another seeker must not take over my map
            unanswered
                .filter((q) => !makers.get()[q.key] || stageOf(q) !== "draft")
                .pop();
        const colorblind = colorblindMode.get();
        const overlays: Overlay[] = [];
        /** The tried draft whose own answers show what it takes away. */
        let ownTry: number | undefined;

        for (const question of list) {
            const answers = entries.get(question.key)?.shown?.answers;
            if (!answers || off.has(question.key)) continue;
            if (!(endgame || affectsArea(question))) continue;
            // Once answered, only what remains matters, not inside or outside
            if (question.data.answered !== false) continue;
            // Under way: no end yet, so nothing to split at
            if (question.id === "thermometer" && isParked(question.data)) {
                continue;
            }
            const focused = question.key === target?.key;
            const known = focused ? truthOf(question.key) : null;
            const truth =
                known && answers.some((x) => x.id === known.answerId)
                    ? known
                    : null;

            // What would remain with an answer the seekers try on a draft
            const wish = focused ? triedAnswers.get()[question.key] : undefined;
            const tried = answers.find((x) => x.id === wish)?.id;
            const meant = truth?.answerId ?? tried;
            if (tried) ownTry = question.key;

            const largest = Math.max(...answers.map((x) => x.share));
            // No side of a thermometer stands out; they are much alike in size
            const equal = question.id === "thermometer" || answers.length < 2;
            const alone = answers.filter((x) => x.area).length === 1;
            answers.forEach((answer, i) => {
                if (!answer.area) return;
                const letter =
                    colorblind || question.id === "tentacles"
                        ? `${LETTERS[i % LETTERS.length]} `
                        : "";
                const name =
                    letter +
                    answer.label +
                    (endgame && alone ? `: ${whole}` : "");
                const correct = meant === answer.id;
                const dimmed = !!meant && !correct;
                const amount =
                    answer.fits !== undefined
                        ? answer.fits
                            ? "The station stays in"
                            : "Rules the station out"
                        : answer.squareMetres === undefined
                          ? `${Math.round(answer.share * 100)}% of the area left`
                          : `${shareText(answer.share)} of what is left, ${areaText(answer.squareMetres)}`;
                overlays.push({
                    type: "area",
                    id: `${question.key}:${answer.id}`,
                    area: answer.area,
                    fill: dimmed ? DIMMED : answer.color,
                    fillOpacity: !focused
                        ? 0
                        : meant
                          ? correct
                              ? 0.35
                              : 0.3
                          : !equal && answer.share === largest
                            ? LARGEST_OPACITY
                            : ANSWER_OPACITY,
                    stroke: answer.color,
                    dashed: !focused || dimmed,
                    strong: correct,
                    ...(focused && {
                        label: name,
                        short: letter.trim() || undefined,
                        pattern: !colorblind
                            ? undefined
                            : dimmed
                              ? undefined
                              : PATTERNS[i % PATTERNS.length],
                        popup: {
                            title: name,
                            text: amount,
                            action:
                                answerUse(question) !== "try"
                                    ? "Pick this answer"
                                    : tried === answer.id
                                      ? "Stop what if"
                                      : "What if this?",
                            run: () => {
                                const { key } = question;
                                const { id, label } = answer;
                                if (offerAnswer(key, id, label, pickAnswer)) {
                                    return;
                                }
                                noticeToast(UserX, "Hiders answer this", {
                                    detail: "Or use the question card",
                                    sentence:
                                        "The hiders answer this one. To enter the answer yourself, use the question card.",
                                    toastId: "hiders-answer",
                                });
                            },
                        },
                    }),
                });
            });
            if (truth) overlays.push(...hereMark(truth));
            if (focused && question.id === "thermometer") {
                overlays.push(middleLine(question));
            }
        }
        mapOverlays.setKey("answers", overlays);
        const assumed = chain.get().length ? scenario.get() : null;
        const drawn = scenarioOverlays(assumed, ownTry);
        if (drawn.length || mapOverlays.get().whatif) {
            mapOverlays.setKey("whatif", drawn.length ? drawn : undefined);
        }
    };

    const drawReferences = () => {
        const overlays: Overlay[] = [];
        const focus = focusedQuestion.get();
        visible().forEach((question) => {
            if (
                question.key !== focus ||
                question.data.answered !== false ||
                question.data.pinHidden
            ) {
                return;
            }
            const found = references.get(question.key)?.found;
            if (!found?.point || question.id === "thermometer") return;
            const data = question.data as {
                lat: number;
                lng: number;
            };
            overlays.push({
                type: "point",
                id: `ref:${question.key}`,
                kind: "place",
                ...found.point,
                label: found.name,
                number: questionNumber(questions.get(), question.key),
                color: questionStyle(question, colorblindMode.get()).fill,
                permanent: true,
                // The distance matters only for measuring
                ...(question.id === "measuring" && {
                    from: { lat: data.lat, lng: data.lng },
                }),
            });
        });
        mapOverlays.setKey("references", overlays);
    };

    const publish = (key: number) => {
        const entry = entries.get(key);
        if (!entry?.shown) return;
        const { answers, counts } = entry.shown;
        const question = questions.get().find((q) => q.key === key);
        const current = question ? currentAnswerId(question) : null;

        answerPreviews.setKey(key, {
            state: "ready",
            updating: entry.updating,
            answers: answers.map((answer, i) => ({
                ...answer,
                // Loaded stations already obey a saved answer, so the
                // counts of the other answers would be wrong
                stations:
                    question && (current === null || current === answer.id)
                        ? (counts[i] ?? null)
                        : null,
            })),
        });
    };

    /** Everything new at once: areas, names and numbers. */
    const reveal = (key: number, entry: Entry) => {
        entry.shown = {
            answers: entry.answers!,
            counts: entry.counted?.values ?? [],
        };
        entry.updating = false;
        publish(key);
        drawAnswers();
    };

    const count = async (key: number, entry: Entry) => {
        if (inEndgame()) return;
        const stationKey = `${idOf(trainStations.get())}:${leftOut().join()}`;
        if (!entry.answers || entry.counted?.key === stationKey) return;
        entry.counter?.abort();
        const controller = new AbortController();
        entry.counter = controller;
        entry.counted = { key: stationKey, values: [] };
        try {
            const values = await countStations(
                { ...entry, answers: entry.answers },
                controller.signal,
            );
            if (controller.signal.aborted || entries.get(key) !== entry) return;
            entry.counted.values = values;
            reveal(key, entry);
        } catch (error) {
            if (controller.signal.aborted) return;
            console.log(error);
            reveal(key, entry);
        }
    };

    const computeZone = async (
        key: number,
        entry: Entry,
        assumed: Assumption[],
        mapData: MapArea,
    ) => {
        const { signal } = entry.controller;
        const outdated = () => signal.aborted || entries.get(key) !== entry;
        const found = searchState.get();
        if (found?.state !== "ready") return;
        const radius = zoneRadius.get();
        const unit = hidingRadiusUnits.get();
        try {
            const asked = planned(entry.question);
            const steps = await assumeAll(
                assumed,
                found.remaining,
                mapData,
                found,
                signal,
            );
            const left = steps.length ? steps.at(-1)!.left : found.remaining;
            const answers = await zoneAnswers(
                asked,
                // With nothing left there is nothing to split either
                { ...found, remaining: left ?? found.remaining },
                {
                    basis: basisInZone(asked, found.place),
                    radius,
                    unit,
                    mapData,
                },
                signal,
            );
            if (outdated()) return;
            const total = turf.area(left ?? found.remaining);
            entry.before = steps;
            entry.answers = answers.map((answer) =>
                left
                    ? {
                          ...answer,
                          share: answer.area
                              ? turf.area(answer.area) / total
                              : 0,
                      }
                    : {
                          ...answer,
                          area: null,
                          share: 0,
                          ...(answer.squareMetres !== undefined && {
                              squareMetres: 0,
                          }),
                      },
            );
            reveal(key, entry);
        } catch (error) {
            fail(key, error, outdated);
        }
    };

    const fail = (key: number, error: unknown, outdated: () => boolean) => {
        if (outdated()) return;
        console.log(error);
        answerPreviews.setKey(key, {
            state: "error",
            message: errorMessage(error),
        });
        const entry = entries.get(key);
        if (entry) entry.shown = undefined;
        drawAnswers();
    };

    const compute = async (
        key: number,
        entry: Entry,
        others: Question[],
        assumed: Assumption[],
        mapData: MapArea,
    ) => {
        const { signal } = entry.controller;
        const outdated = () => signal.aborted || entries.get(key) !== entry;
        try {
            const possible = await possibleAnswers(
                planned(entry.question),
                mapData,
                signal,
            );
            const known = await answeredArea(others, mapData, signal);
            const steps = await assumeAll(
                assumed,
                known,
                mapData,
                null,
                signal,
            );
            if (outdated()) return;
            entry.before = steps;
            const base = steps.length ? steps.at(-1)!.left : known;
            const total = base ? turf.area(base) : 0;

            const pause = slicer(signal);
            const answers: Computed[] = [];
            for (const answer of possible) {
                await pause();
                const area: Area | null =
                    base && answer.area
                        ? await combineSoftly(
                              mapData,
                              [base, answer.area],
                              signal,
                          )
                        : null;
                answers.push({
                    ...answer,
                    area,
                    share: area && total ? turf.area(area) / total : 0,
                });
            }
            if (outdated()) return;
            entry.answers = answers;
            if (inEndgame()) reveal(key, entry);
            else count(key, entry);
        } catch (error) {
            fail(key, error, outdated);
        }
    };

    /* What all assumptions leave together */

    let assuming: { signature: string; controller: AbortController } | null =
        null;
    const syncScenario = async (
        mapData: MapArea | null,
        others: Question[],
        zone: SearchResult | null,
    ) => {
        const list = chain.get();
        const signature = [
            mapData && idOf(mapData),
            zone && idOf(zone.remaining),
            idOf(trainStations.get()),
            leftOut().join(),
            ...others.map((q) => signatureOf(q, COSMETIC)),
            "what if",
            ...list.map(assumptionText),
        ].join("|");
        if (assuming?.signature === signature) return;
        assuming?.controller.abort();
        const controller = new AbortController();
        assuming = { signature, controller };
        if (!mapData || !list.length || (inEndgame() && !zone)) {
            scenario.set(null);
            return;
        }
        const { signal } = controller;
        try {
            const start = zone
                ? zone.remaining
                : await answeredArea(others, mapData, signal);
            const steps = await assumeAll(list, start, mapData, zone, signal);
            if (signal.aborted) return;
            const left = steps.length ? steps.at(-1)!.left : start;
            const found = {
                steps,
                left,
                share: start && left ? turf.area(left) / turf.area(start) : 0,
                stations: null as number | null,
            };
            scenario.set(found);
            if (zone || !trainStations.get().length) return;
            const asked = steps.map((x) => x.question);
            const fitting = await fittingStations(
                stationsLeft(),
                asked,
                signal,
            );
            const { length } = await stationsIn(fitting, left, asked, signal);
            if (!signal.aborted) scenario.set({ ...found, stations: length });
        } catch (error) {
            if (signal.aborted) return;
            console.log(error);
            assuming = null;
        }
    };

    const drop = (key: number) => {
        const entry = entries.get(key);
        entry?.controller.abort();
        entry?.counter?.abort();
        entries.delete(key);
    };

    const syncReferences = (targets: Question[], mapData: MapArea | null) => {
        const wanted = targets.filter(
            (q) => mapData && (q.id === "matching" || q.id === "measuring"),
        );
        for (const [key, reference] of references) {
            if (!wanted.some((q) => q.key === key)) {
                reference.controller.abort();
                references.delete(key);
            }
        }
        for (const question of wanted) {
            const next = `${signatureOf(question, [...COSMETIC, ...ANSWER])}:${idOf(mapData!)}`;
            const old = references.get(question.key);
            if (old?.signature === next) continue;
            old?.controller.abort();

            const controller = new AbortController();
            const reference: NonNullable<ReturnType<typeof references.get>> = {
                signature: next,
                controller,
            };
            references.set(question.key, reference);
            findReference(question, { signal: controller.signal })
                .then((found) => {
                    if (controller.signal.aborted) return;
                    reference.found = found;
                    drawReferences();
                })
                .catch((error) => {
                    if (!controller.signal.aborted) console.log(error);
                });
        }
    };

    const sync = () => {
        // Areas under a moving pin would be wrong anyway, and slow it down
        if (isPinMoving()) return;
        const mapData = mapGeoJSON.get() as MapArea | null;
        const list = visible();
        const focus = focusedQuestion.get();
        const endgame = inEndgame();
        const found = searchState.get();
        const zone = endgame && found?.state === "ready" ? found : null;
        const targets = list.filter(
            (q) => q.data.answered === false || (!endgame && q.key === focus),
        );

        const keys = new Set([
            ...entries.keys(),
            ...Object.keys(answerPreviews.get()).map(Number),
        ]);
        for (const key of keys) {
            if (mapData && targets.some((q) => q.key === key)) continue;
            drop(key);
            answerPreviews.setKey(key, undefined as never);
        }

        // Until the zone is known, nothing is shown rather than the whole map
        if (endgame && !zone) {
            for (const question of mapData ? targets : []) {
                drop(question.key);
                answerPreviews.setKey(question.key, { state: "loading" });
            }
        }

        for (const question of mapData && (!endgame || zone) ? targets : []) {
            const others = list.filter(
                (q) => q.key !== question.key && q.data.answered !== false,
            );
            const assumed = assumedBefore(question.key);
            const next = [
                idOf(mapData!),
                signatureOf(question, [...COSMETIC, ...ANSWER]),
                // In the endgame the zone holds what the others left
                ...(zone
                    ? [idOf(zone.remaining), basisInZone(question, zone.place)]
                    : others.map((q) => signatureOf(q, COSMETIC))),
                ...assumed.map(assumptionText),
            ].join("|");

            const old = entries.get(question.key);
            if (old?.signature === next) {
                old.question = question;
                // Ready again if a pin went back to where it was
                old.updating = old.shown?.answers !== old.answers;
                publish(question.key);
                count(question.key, old);
                continue;
            }
            drop(question.key);
            const entry: Entry = {
                question,
                before: [],
                signature: next,
                controller: new AbortController(),
                shown: old?.shown,
                updating: !!old?.shown,
            };
            entries.set(question.key, entry);
            // Another seeker is still at it: every step on the way would cost
            // this phone as much as the one that counts
            const busy = old ? busyFor(question.key) : 0;
            if (busy) {
                entry.signature = "";
                clearTimeout(waiting);
                waiting = setTimeout(schedule, busy);
            }
            if (entry.shown) publish(question.key);
            else answerPreviews.setKey(question.key, { state: "loading" });
            if (busy) continue;
            if (zone) computeZone(question.key, entry, assumed, mapData!);
            else compute(question.key, entry, others, assumed, mapData!);
        }

        void syncScenario(
            mapData,
            list.filter((q) => q.data.answered !== false),
            zone,
        );
        syncReferences(targets, mapData);
        drawAnswers();
        drawReferences();
    };

    const schedule = () => {
        clearTimeout(timer);
        timer = setTimeout(sync, DEBOUNCE);
    };

    const stops = [
        questions.listen(schedule),
        mapGeoJSON.listen(schedule),
        focusedQuestion.listen(schedule),
        trainStations.listen(schedule),
        disabledStations.listen(schedule),
        disregardedStations.listen(schedule),
        colorblindMode.listen(schedule),
        questionColours.listen(schedule),
        movingPin.listen((move, before) => {
            // At once, so that the guiding circle stays until the areas come
            const entry = !move && before && entries.get(before.key);
            if (entry && entry.shown) {
                entry.updating = true;
                publish(before.key);
            }
            schedule();
        }),
        closedKeys.listen(schedule),
        awayDrafts.listen(schedule),
        stationSearch.listen(schedule),
        searchState.listen(schedule),
        hiderAnswers.listen(drawAnswers),
        offZoneMap.listen(schedule),
        triedAnswers.listen(drawAnswers),
        chain.listen(schedule),
        scenario.listen(drawAnswers),
        makers.listen(drawAnswers),
        hider.listen(drawAnswers),
        hidesLocation.listen(drawAnswers),
        questionCommand.listen((command) => {
            if (command?.action !== "retry") return;
            if (answerPreviews.get()[command.key]?.state === "error") {
                drop(command.key);
            }
            references.get(command.key)?.controller.abort();
            references.delete(command.key);
            schedule();
        }),
    ];
    schedule();

    return () => {
        clearTimeout(timer);
        clearTimeout(waiting);
        stops.forEach((stop) => stop());
        for (const key of [...entries.keys()]) drop(key);
        for (const reference of references.values()) {
            reference.controller.abort();
        }
        references.clear();
        assuming?.controller.abort();
        scenario.set(null);
        mapOverlays.setKey("whatif", undefined);
        answerPreviews.set({});
        mapOverlays.setKey("answers", undefined);
        mapOverlays.setKey("references", undefined);
    };
};
