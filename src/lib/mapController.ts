import type { Feature, FeatureCollection } from "geojson";

import {
    questionCommand,
    type QuestionStatus,
    setQuestionStatus,
} from "@/lib/questionStatus";
import type { Area, MapArea } from "@/maps/engine";
import type { Question } from "@/maps/schema";

export type PlanningShape = FeatureCollection | Feature;

export interface MapControllerDeps {
    computeArea: (
        question: Question,
        mapData: MapArea,
        signal: AbortSignal,
    ) => Promise<Area | null>;
    combine: (mapData: MapArea, areas: (Area | null)[]) => Area | null;
    /** Hider mode: returns the question with its answer filled in. */
    prepare?: (question: Question) => Promise<Question>;
    /** Outline shown for an unlocked question in planning mode. */
    planning?: (
        question: Question,
    ) => Promise<PlanningShape | false | null | undefined>;
    setStatus?: (key: number, status: QuestionStatus | null) => void;
    commands?: Pick<typeof questionCommand, "listen">;
}

export interface MapSnapshot {
    mapData: MapArea;
    /** What is still possible; null when nothing is left. */
    area: Area | null;
    planning: { key: number; shape: PlanningShape }[];
    /** Number of questions still loading. */
    pending: number;
    /** Changes only when the set of applied results changes. */
    revision: string;
}

export interface MapControllerCallbacks {
    onChange: (snapshot: MapSnapshot) => void;
    /** `prepare` changed these fields of a question. */
    onPrepared?: (key: number, patch: Record<string, unknown>) => void;
    onError?: (error: unknown) => void;
}

export interface MapControllerSettings {
    planningMode: boolean;
    hider: false | { latitude: number; longitude: number };
}

interface Entry {
    question: Question;
    signature: string;
    controller: AbortController;
    state: "loading" | "done" | "error" | "cancelled";
    /** Set once computed; `resultId` identifies the computation. */
    area?: Area | null;
    resultId?: number;
    shape?: PlanningShape;
}

/** Changes to these never change the map. */
const COSMETIC = new Set([
    "color",
    "colorA",
    "colorB",
    "collapsed",
    "zoneName",
]);

const stringify = (value: unknown) =>
    JSON.stringify(value, (field, v) => {
        if (COSMETIC.has(field)) return undefined;
        if (v && typeof v === "object" && !Array.isArray(v)) {
            return Object.fromEntries(
                Object.keys(v)
                    .sort()
                    .map((k) => [k, v[k]]),
            );
        }
        return v;
    });

export const createMapController = (
    deps: MapControllerDeps,
    callbacks: MapControllerCallbacks,
) => {
    const setStatus = deps.setStatus ?? setQuestionStatus;
    const entries = new Map<number, Entry>();
    let order: number[] = [];
    let mapData: MapArea | null = null;
    let settings: MapControllerSettings = { planningMode: false, hider: false };
    let mapId = 0;
    let resultCount = 0;
    let combined: { revision: string; area: Area | null } | null = null;

    const signatureOf = (question: Question) =>
        stringify({
            id: question.id,
            data: question.data,
            planning: question.data.drag && settings.planningMode,
            hider: question.data.drag && settings.hider,
        });

    const emit = () => {
        if (!mapData) return;

        const list = order.map((key) => [key, entries.get(key)!] as const);
        const applied = list.filter(([, e]) => e.area !== undefined);
        const revision = [mapId, ...applied.map(([, e]) => e.resultId)].join();

        try {
            if (combined?.revision !== revision) {
                const areas = applied.map(([, e]) => e.area!);
                combined = {
                    revision,
                    area: areas.includes(null as any)
                        ? null
                        : deps.combine(mapData, areas),
                };
            }

            callbacks.onChange({
                mapData,
                area: combined.area,
                revision,
                pending: list.filter(([, e]) => e.state === "loading").length,
                planning: list.flatMap(([key, e]) =>
                    e.shape ? [{ key, shape: e.shape }] : [],
                ),
            });
        } catch (error) {
            callbacks.onError?.(error);
        }
    };

    const run = async (
        key: number,
        entry: Entry,
        controller: AbortController,
        data: MapArea,
    ) => {
        const { signal } = controller;
        // Superseded, cancelled or deleted: drop the result
        const outdated = () =>
            signal.aborted ||
            entries.get(key) !== entry ||
            entry.controller !== controller;

        try {
            let question = entry.question;

            if (deps.prepare && settings.hider && question.data.drag) {
                const prepared = await deps.prepare(structuredClone(question));
                if (outdated()) return;

                const before = question.data as Record<string, unknown>;
                const patch = Object.fromEntries(
                    Object.entries(prepared.data).filter(
                        ([field, value]) =>
                            stringify(value) !== stringify(before[field]),
                    ),
                );
                question = prepared;
                entry.question = prepared;
                // So that writing the answer back does not start over
                entry.signature = signatureOf(prepared);
                if (Object.keys(patch).length > 0)
                    callbacks.onPrepared?.(key, patch);
                if (outdated()) return;
            }

            if (settings.planningMode && question.data.drag) {
                const shape = await deps.planning?.(question);
                if (outdated()) return;
                entry.shape = shape || undefined;
            } else {
                const area = await deps.computeArea(question, data, signal);
                if (outdated()) return;
                entry.area = area;
                entry.resultId = ++resultCount;
            }

            entry.state = "done";
            setStatus(key, null);
        } catch (error) {
            if (outdated()) return;
            console.log(error);
            entry.state = "error";
            setStatus(key, {
                state: "error",
                message:
                    error instanceof Error && error.message
                        ? error.message
                        : "Could not load this question",
            });
        }

        emit();
    };

    const start = (key: number, question: Question) => {
        entries.get(key)?.controller.abort();

        const controller = new AbortController();
        const entry: Entry = {
            question,
            signature: signatureOf(question),
            controller,
            state: "loading",
        };
        entries.set(key, entry);
        setStatus(key, { state: "loading" });
        run(key, entry, controller, mapData!);
    };

    const remove = (key: number) => {
        entries.get(key)?.controller.abort();
        entries.delete(key);
        setStatus(key, null);
    };

    const stopListening = (deps.commands ?? questionCommand).listen(
        (command) => {
            if (!command) return;
            const entry = entries.get(command.key);
            if (!entry) return;

            if (command.action === "retry") {
                start(command.key, entry.question);
            } else if (entry.state === "loading") {
                entry.controller.abort();
                entry.state = "cancelled";
                setStatus(command.key, { state: "cancelled" });
            } else {
                return;
            }
            emit();
        },
    );

    return {
        update(
            questions: Question[],
            nextMapData: MapArea | null,
            nextSettings: MapControllerSettings = settings,
        ) {
            const newMap = nextMapData !== mapData;
            if (newMap) mapId++;
            mapData = nextMapData;
            settings = nextSettings;

            // Without a game area there is nothing to compute yet
            const visible = mapData
                ? questions.filter((q) => !q.data.hidden)
                : [];
            order = visible.map((q) => q.key);

            for (const key of [...entries.keys()]) {
                if (!order.includes(key)) remove(key);
            }

            for (const question of visible) {
                const entry = entries.get(question.key);
                if (
                    newMap ||
                    !entry ||
                    entry.signature !== signatureOf(question)
                ) {
                    start(question.key, question);
                } else {
                    entry.question = question;
                }
            }

            emit();
        },
        destroy() {
            stopListening();
            for (const key of [...entries.keys()]) remove(key);
            mapData = null;
        },
    };
};
