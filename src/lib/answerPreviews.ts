import * as turf from "@turf/turf";
import { map } from "nanostores";
import { toast } from "react-toastify";

import { colorblindMode, focusedQuestion } from "@/lib/appearance";
import {
    disabledStations,
    disregardedStations,
    mapGeoJSON,
    questions,
    trainStations,
    updateQuestionData,
} from "@/lib/context";
import { mapOverlays, type Overlay } from "@/lib/mapOverlays";
import { questionCommand } from "@/lib/questionStatus";
import { type Pattern, pinStyle } from "@/lib/questionStyle";
import { canPickAnswer } from "@/lib/share/manualAnswers";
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
    /** Share of the area left by all other questions, 0 to 1. */
    share: number;
    /** Stations left with this answer; null while no stations are loaded. */
    stations: number | null;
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
        | { state: "ready"; answers: AnswerPreview[] }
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
        preview?.state === "ready"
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
const COSMETIC = ["color", "colorA", "colorB", "collapsed", "drag", "zoneName"];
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
            await new Promise((resolve) => setTimeout(resolve));
            start = Date.now();
        }
        signal.throwIfAborted();
    };
};

type Computed = Omit<AnswerPreview, "stations">;

interface Entry {
    question: Question;
    signature: string;
    controller: AbortController;
    answers?: Computed[];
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

    const visible = () => questions.get().filter((q) => !q.data.hidden);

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
            const answers = entries.get(question.key)?.answers;
            if (!answers || !affectsArea(question)) continue;
            // Once answered, only what remains matters, not inside or outside
            if (question.data.answered !== false) continue;
            const focused = question.key === target?.key;

            // The largest area is tinted lightly, so streets stay readable
            const largest = Math.max(...answers.map((x) => x.share));
            answers.forEach((answer, i) => {
                if (!answer.area) return;
                const opacity =
                    answers.length > 1 && answer.share === largest ? 0.08 : 0.2;
                const letter =
                    colorblind || question.id === "tentacles"
                        ? `${LETTERS[i % LETTERS.length]} `
                        : "";
                const name = letter + answer.label;
                overlays.push({
                    type: "area",
                    id: `${question.key}:${answer.id}`,
                    area: answer.area,
                    fill: answer.color,
                    fillOpacity: focused ? opacity : 0,
                    stroke: answer.color,
                    dashed: !focused,
                    ...(focused && {
                        label: name,
                        short: letter.trim() || undefined,
                        pattern: colorblind
                            ? PATTERNS[i % PATTERNS.length]
                            : undefined,
                        popup: {
                            title: name,
                            text: `${Math.round(answer.share * 100)}% of the area left`,
                            action: "Pick this answer",
                            run: () => {
                                if (canPickAnswer(question.key)) {
                                    pickAnswer(question.key, answer.id);
                                    return;
                                }
                                toast.info(
                                    "The hiders answer this one. To enter the answer yourself, use the question card.",
                                    { toastId: "hiders-answer" },
                                );
                            },
                        },
                    }),
                });
            });
        }
        mapOverlays.setKey("answers", overlays);
    };

    const drawReferences = () => {
        const overlays: Overlay[] = [];
        const focus = focusedQuestion.get();
        visible().forEach((question) => {
            if (question.key !== focus || question.data.answered !== false) {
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
                number:
                    questions.get().findIndex((q) => q.key === question.key) +
                    1,
                color: pinStyle(data.color, colorblindMode.get()).fill,
                from: { lat: data.lat, lng: data.lng },
            });
        });
        mapOverlays.setKey("references", overlays);
    };

    const publish = (key: number) => {
        const entry = entries.get(key);
        if (!entry?.answers) return;
        const question = questions.get().find((q) => q.key === key);
        const current = question ? currentAnswerId(question) : null;

        answerPreviews.setKey(key, {
            state: "ready",
            answers: entry.answers.map((answer, i) => ({
                ...answer,
                // Loaded stations already obey a saved answer, so the
                // counts of the other answers would be wrong
                stations:
                    question &&
                    affectsArea(question) &&
                    (current === null || current === answer.id)
                        ? (entry.counted?.values[i] ?? null)
                        : null,
            })),
        });
    };

    const count = async (key: number, entry: Entry) => {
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
            publish(key);
        } catch (error) {
            if (!controller.signal.aborted) console.log(error);
        }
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
            publish(key);
            drawAnswers();
            count(key, entry);
        } catch (error) {
            if (outdated()) return;
            console.log(error);
            answerPreviews.setKey(key, {
                state: "error",
                message: errorMessage(error),
            });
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
        const mapData = mapGeoJSON.get() as MapArea | null;
        const list = visible();
        const focus = focusedQuestion.get();
        const targets = list.filter(
            (q) => q.data.answered === false || q.key === focus,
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

        for (const question of mapData ? targets : []) {
            const others = list.filter(
                (q) => q.key !== question.key && q.data.answered !== false,
            );
            const next = [
                idOf(mapData!),
                signature(question, [...COSMETIC, ...ANSWER]),
                ...others.map((q) => signature(q, COSMETIC)),
            ].join("|");

            const old = entries.get(question.key);
            if (old?.signature === next) {
                old.question = question;
                publish(question.key);
                count(question.key, old);
                continue;
            }
            drop(question.key);
            const entry: Entry = {
                question,
                signature: next,
                controller: new AbortController(),
            };
            entries.set(question.key, entry);
            answerPreviews.setKey(question.key, { state: "loading" });
            compute(question.key, entry, others, mapData!);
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
