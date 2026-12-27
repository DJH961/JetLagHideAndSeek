import * as turf from "@turf/turf";
import { UserX } from "lucide-react";
import { map } from "nanostores";
import { toast } from "react-toastify";

import { noticeToast } from "@/components/game/NoticeToast";
import { colorblindMode, focusedQuestion } from "@/lib/appearance";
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
import { hider } from "@/lib/hider";
import { hiderAnswers } from "@/lib/hiderController";
import { mapOverlays, type Overlay } from "@/lib/mapOverlays";
import { nextTask } from "@/lib/nextTask";
import { questionNumber } from "@/lib/numbering";
import { isPinMoving, movingPin } from "@/lib/pinMove";
import { questionCommand } from "@/lib/questionStatus";
import { type Pattern, pinStyle } from "@/lib/questionStyle";
import {
    areaText,
    previewBasis,
    searchState,
    shareText,
    stationSearch,
    zoneAnswers,
} from "@/lib/searchStation";
import { canPickAnswer } from "@/lib/share/manualAnswers";
import { zoneRadius } from "@/lib/zoneRadius";
import {
    affectsArea,
    answerChoices,
    currentAnswerId,
    type PossibleAnswer,
    possibleAnswers,
} from "@/maps/answers";
import {
    type Area,
    combineAreas,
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
/** Longest stretch of work before letting the page react again. */
const SLICE = 30;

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
    "location",
    "hiderCloser",
];

const signature = (question: Question, ignored: string[]) =>
    question.id +
    JSON.stringify(question.data, (field, value) =>
        ignored.includes(field) ? undefined : value,
    );

const ids = new WeakMap<object, number>();
let nextId = 0;
const idOf = (value: object) => {
    if (!ids.has(value)) ids.set(value, ++nextId);
    return ids.get(value)!;
};

const slicer = (signal: AbortSignal) => {
    let start = Date.now();
    return async () => {
        if (Date.now() - start >= SLICE) {
            await nextTask();
            start = Date.now();
        }
        signal.throwIfAborted();
    };
};

type Computed = Omit<AnswerPreview, "stations">;

/** Seekers playing the endgame see only what happens to that one zone. */
const inEndgame = () => {
    const search = stationSearch.get();
    return !!search && !search.hider;
};

/** The true answer on a hider's phone, to check a question by the map. */
const truthOf = (key: number) => {
    if (!hider.get().enabled) return null;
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
            permanent: true,
        },
    ];
};

/** Where warmer turns into colder: square to the way travelled. */
export const middleLine = ({ data }: Question) => {
    const { latA, lngA, latB, lngB } = data as unknown as Record<string, number>;
    const a = [lngA, latA];
    const b = [lngB, latB];
    const length = turf.distance(a, b);
    if (!(length > 0)) return null;
    const middle = turf.midpoint(a, b);
    const bearing = turf.bearing(a, b);
    const area = mapGeoJSON.get() as MapArea | null;
    const [w, s, e, n] = area ? turf.bbox(area) : turf.bbox(middle);
    const reach = Math.max(length, turf.distance([w, s], [e, n]));
    return turf.lineString(
        [bearing - 90, bearing + 90].map(
            (to) => turf.destination(middle, reach, to).geometry.coordinates,
        ),
    );
};

/** Grey over what is not the true answer. */
const DIMMED = "#6B7280";

interface Entry {
    question: Question;
    signature: string;
    controller: AbortController;
    answers?: Computed[];
    /** On screen: kept from before the change until all of it is ready. */
    shown?: { answers: Computed[]; counts: (number | null)[] };
    updating?: boolean;
    counter?: AbortController;
    counted?: { key: string; values: (number | null)[] };
}

/** Stations which don't count: not in the game, or ruled out by the seekers. */
const leftOut = () => [...disabledStations.get(), ...disregardedStations.get()];

const countStations = async (answers: Computed[], signal: AbortSignal) => {
    const out = new Set(leftOut());
    const zones = trainStations
        .get()
        .filter((zone) => !out.has(zone.properties?.properties?.id));
    if (trainStations.get().length === 0) return answers.map(() => null);

    const pause = slicer(signal);
    const boxes = zones.map((zone) => turf.bbox(zone));
    const counts: number[] = [];
    for (const { area } of answers) {
        let count = 0;
        if (area) {
            const [w, s, e, n] = turf.bbox(area);
            for (let i = 0; i < zones.length; i++) {
                await pause();
                const [zw, zs, ze, zn] = boxes[i];
                if (zw > e || ze < w || zs > n || zn < s) continue;
                const center = zones[i].properties?.geometry;
                if (
                    (center && turf.booleanPointInPolygon(center, area)) ||
                    turf.booleanIntersects(zones[i], area)
                )
                    count++;
            }
        }
        counts.push(count);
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

    const visible = () =>
        questions
            .get()
            .filter((q) => !q.data.hidden && !closedKeys.get().has(q.key));

    const drawAnswers = () => {
        const list = visible();
        const focus = focusedQuestion.get();
        const unanswered = list.filter((q) => q.data.answered === false);
        const target =
            list.find((q) => q.key === focus) ??
            unanswered[unanswered.length - 1];
        const colorblind = colorblindMode.get();
        const overlays: Overlay[] = [];

        for (const question of list) {
            const answers = entries.get(question.key)?.shown?.answers;
            if (!answers || !affectsArea(question)) continue;
            // Once answered, only what remains matters, not inside or outside
            if (question.data.answered !== false) continue;
            const focused = question.key === target?.key;
            const known = focused ? truthOf(question.key) : null;
            const truth =
                known && answers.some((x) => x.id === known.answerId)
                    ? known
                    : null;

            // The largest area is tinted lightly, so streets stay readable
            const largest = Math.max(...answers.map((x) => x.share));
            // Seekers stand on the warmer side: that is where they ended
            const mine =
                question.id === "thermometer"
                    ? (truth?.answerId ?? "warmer")
                    : null;
            answers.forEach((answer, i) => {
                if (!answer.area) return;
                const opacity =
                    answers.length > 1 && answer.share === largest ? 0.08 : 0.2;
                const letter =
                    colorblind || question.id === "tentacles"
                        ? `${LETTERS[i % LETTERS.length]} `
                        : "";
                const name = letter + answer.label + (mine ? " side" : "");
                const correct = truth?.answerId === answer.id;
                const dimmed = !!truth && !correct;
                const amount =
                    answer.squareMetres === undefined
                        ? `${Math.round(answer.share * 100)}% of the area left`
                        : `${shareText(answer.share)} of what is left, ${areaText(answer.squareMetres)}`;
                overlays.push({
                    type: "area",
                    id: `${question.key}:${answer.id}`,
                    area: answer.area,
                    fill: dimmed ? DIMMED : answer.color,
                    fillOpacity: !focused
                        ? 0
                        : mine
                          ? answer.id === mine
                              ? 0.4
                              : 0.14
                          : truth
                          ? correct
                              ? 0.35
                              : 0.3
                          : opacity,
                    stroke: answer.color,
                    dashed: !focused || dimmed,
                    strong: correct,
                    ...(focused && {
                        label: name,
                        short: letter.trim() || undefined,
                        // The side which is not mine is hatched
                        pattern: mine
                            ? answer.id === mine
                                ? undefined
                                : "diagonal"
                            : colorblind && !dimmed
                              ? PATTERNS[i % PATTERNS.length]
                              : undefined,
                        popup: {
                            title: name,
                            text: amount,
                            action: "Pick this answer",
                            run: () => {
                                if (canPickAnswer(question.key)) {
                                    pickAnswer(question.key, answer.id);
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
            const middle = focused && mine ? middleLine(question) : null;
            if (middle) {
                overlays.push({
                    type: "area",
                    id: `${question.key}:middle`,
                    area: middle as unknown as Area,
                    fill: "#14202B",
                    fillOpacity: 0,
                    stroke: "#14202B",
                    strong: true,
                });
            }
        }
        mapOverlays.setKey("answers", overlays);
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
                color: Parameters<typeof pinStyle>[0];
            };
            overlays.push({
                type: "point",
                id: `ref:${question.key}`,
                kind: "place",
                ...found.point,
                label: found.name,
                number: questionNumber(questions.get(), question.key),
                color: pinStyle(data.color, colorblindMode.get()).fill,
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
                    question &&
                    affectsArea(question) &&
                    (current === null || current === answer.id)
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
                entry.answers,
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

    const computeZone = async (key: number, entry: Entry, mapData: MapArea) => {
        const { signal } = entry.controller;
        const outdated = () => signal.aborted || entries.get(key) !== entry;
        const found = searchState.get();
        if (found?.state !== "ready") return;
        const radius = zoneRadius.get();
        const unit = hidingRadiusUnits.get();
        try {
            const answers = await zoneAnswers(
                entry.question,
                found,
                {
                    basis: previewBasis(
                        entry.question,
                        found.place,
                        stationSearch.get()?.basis ?? {},
                        radius,
                        unit,
                    ),
                    radius,
                    unit,
                    mapData,
                },
                signal,
            );
            if (outdated()) return;
            const total = turf.area(found.remaining);
            entry.answers = answers.map((answer) => ({
                ...answer,
                share: (answer.squareMetres ?? 0) / total,
            }));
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
        mapData: MapArea,
    ) => {
        const { signal } = entry.controller;
        const outdated = () => signal.aborted || entries.get(key) !== entry;
        try {
            const possible = await possibleAnswers(
                entry.question,
                mapData,
                signal,
            );
            // A question which fails to load restricts nothing
            const results = await Promise.allSettled(
                others.map((q) => computeQuestionArea(q, mapData, signal)),
            );
            if (outdated()) return;
            const base = combineAreas(
                mapData,
                results.flatMap((x) =>
                    x.status === "fulfilled" ? [x.value] : [],
                ),
            );
            const total = base ? turf.area(base) : 0;

            const pause = slicer(signal);
            const answers: Computed[] = [];
            for (const answer of possible) {
                await pause();
                const area: Area | null =
                    base && answer.area
                        ? turf.intersect(
                              turf.featureCollection([base, answer.area]),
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
            const next = `${signature(question, [...COSMETIC, ...ANSWER])}:${idOf(mapData!)}`;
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
            const next = [
                idOf(mapData!),
                signature(question, [...COSMETIC, ...ANSWER]),
                // In the endgame the zone holds what the others left
                ...(zone
                    ? [
                          idOf(zone.remaining),
                          stationSearch.get()?.basis[question.key],
                      ]
                    : others.map((q) => signature(q, COSMETIC))),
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
                signature: next,
                controller: new AbortController(),
                shown: old?.shown,
                updating: !!old?.shown,
            };
            entries.set(question.key, entry);
            if (entry.shown) publish(question.key);
            else answerPreviews.setKey(question.key, { state: "loading" });
            if (zone) computeZone(question.key, entry, mapData!);
            else compute(question.key, entry, others, mapData!);
        }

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
        stationSearch.listen(schedule),
        searchState.listen(schedule),
        hiderAnswers.listen(drawAnswers),
        hider.listen(drawAnswers),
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
        stops.forEach((stop) => stop());
        for (const key of [...entries.keys()]) drop(key);
        for (const reference of references.values()) {
            reference.controller.abort();
        }
        references.clear();
        answerPreviews.set({});
        mapOverlays.setKey("answers", undefined);
        mapOverlays.setKey("references", undefined);
    };
};
