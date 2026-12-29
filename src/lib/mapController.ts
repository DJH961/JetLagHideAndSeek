import {
    questionCommand,
    type QuestionStatus,
    setQuestionStatus,
} from "@/lib/questionStatus";
import type { Area, MapArea } from "@/maps/engine";
import type { Question } from "@/maps/schema";

export interface MapControllerDeps {
    computeArea: (
        question: Question,
        mapData: MapArea,
        signal: AbortSignal,
    ) => Promise<Area | null>;
    combine: (mapData: MapArea, areas: (Area | null)[]) => Area | null;
    /** The same with stops, used together with `breathe`. */
    combineSoftly?: (
        mapData: MapArea,
        areas: (Area | null)[],
        signal: AbortSignal,
    ) => Promise<Area | null>;
    setStatus?: (key: number, status: QuestionStatus | null) => void;
    commands?: Pick<typeof questionCommand, "listen">;
    /**
     * Awaited between heavy steps so that the page stays usable; resolves
     * only while no pin is being placed. Without it everything runs at once.
     */
    breathe?: () => Promise<void>;
    /**
     * With `breathe`: how long results wait for the ones still loading, so
     * that they are combined and drawn once.
     */
    patience?: number;
    /** The pin being placed: what its question computes is outdated. */
    moving?: {
        listen: (run: (move: { key: number } | null) => void) => () => void;
    };
}

export interface MapSnapshot {
    mapData: MapArea;
    /** The questions as they were for this map. */
    source: Question[];
    /** What is still possible; null when nothing is left. */
    area: Area | null;
    /** Number of questions still loading. */
    pending: number;
    /** Their keys. */
    loading: number[];
    /** Changes only when the set of applied results changes. */
    revision: string;
}

export interface MapControllerCallbacks {
    onChange: (snapshot: MapSnapshot) => void;
    onError?: (error: unknown) => void;
}

interface Entry {
    question: Question;
    signature: string;
    controller: AbortController;
    state: "loading" | "done" | "error" | "cancelled";
    /** Aborted because its pin is being moved; restarted afterwards. */
    paused?: boolean;
    /** Set once computed; `resultId` identifies the computation. */
    area?: Area | null;
    resultId?: number;
}

/** Changes to these never change the map. */
const COSMETIC = new Set([
    "color",
    "colorA",
    "colorB",
    "collapsed",
    "pinHidden",
    "pinLocked",
    "zoneName",
    "drag",
]);

/** Everything in a question which can change the map, as text. */
export const stringify = (value: unknown) =>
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
    let source: Question[] = [];
    let mapId = 0;
    let resultCount = 0;
    let combined: { revision: string; area: Area | null } | null = null;

    const signatureOf = (question: Question) =>
        stringify({ id: question.id, data: question.data });

    let queued = false;
    let destroyed = false;

    const emit = () => {
        if (!deps.breathe) {
            const snapshot = snapshotNow();
            if (snapshot) report(snapshot);
            return;
        }
        // Results arriving together are combined and drawn once
        if (queued) return;
        queued = true;
        void deliver();
    };

    /** What is being combined; a newer result makes it outdated. */
    let combining: AbortController | null = null;

    const pendingNow = () =>
        order.filter((key) => entries.get(key)?.state === "loading").length;
    let waitingSince: number | null = null;
    let waiting: ReturnType<typeof setTimeout> | undefined;

    const deliver = async () => {
        await deps.breathe!();
        queued = false;
        if (destroyed) return;
        combining?.abort();
        clearTimeout(waiting);
        if (deps.patience && mapData && pendingNow() > 0) {
            waitingSince ??= Date.now();
            const left = waitingSince + deps.patience - Date.now();
            if (left > 0) {
                waiting = setTimeout(emit, left);
                return;
            }
        }
        waitingSince = null;
        if (deps.combineSoftly && mapData) {
            const controller = (combining = new AbortController());
            const { revision, areas } = appliedNow();
            if (combined?.revision !== revision && !areas.includes(null)) {
                try {
                    const area = await deps.combineSoftly(
                        mapData,
                        areas,
                        controller.signal,
                    );
                    if (controller.signal.aborted) return;
                    combined = { revision, area };
                } catch (error) {
                    if (controller.signal.aborted) return;
                    callbacks.onError?.(error);
                    return;
                }
            }
            // Something changed meanwhile without a result of its own
            if (destroyed || appliedNow().revision !== revision) {
                if (!destroyed && !queued) emit();
                return;
            }
        }
        const snapshot = snapshotNow();
        if (!snapshot) return;
        // Combining and drawing are each long: not in one go
        const id = ++delivery;
        await deps.breathe!();
        if (!destroyed && id === delivery) report(snapshot);
    };
    let delivery = 0;

    const report = (snapshot: MapSnapshot) => {
        try {
            callbacks.onChange(snapshot);
        } catch (error) {
            callbacks.onError?.(error);
        }
    };

    const appliedNow = () => {
        const list = order.map((key) => [key, entries.get(key)!] as const);
        const applied = list.filter(([, e]) => e.area !== undefined);
        return {
            list,
            revision: [mapId, ...applied.map(([, e]) => e.resultId)].join(),
            areas: applied.map(([, e]) => e.area as Area | null),
        };
    };

    const snapshotNow = (): MapSnapshot | null => {
        if (!mapData) return null;

        const { list, revision, areas } = appliedNow();

        try {
            if (combined?.revision !== revision) {
                combined = {
                    revision,
                    area: areas.includes(null)
                        ? null
                        : deps.combine(mapData, areas),
                };
            }

            const loading = list
                .filter(([, e]) => e.state === "loading")
                .map(([key]) => key);
            return {
                mapData,
                source,
                area: combined.area,
                revision,
                pending: loading.length,
                loading,
            };
        } catch (error) {
            callbacks.onError?.(error);
            return null;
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
            // Also lets a newer change replace this one before it starts
            if (deps.breathe) await deps.breathe();
            if (outdated()) return;
            const area = await deps.computeArea(entry.question, data, signal);
            if (outdated()) return;
            entry.area = area;
            entry.resultId = ++resultCount;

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

    const stopMoving = deps.moving?.listen((move) => {
        if (move) {
            const entry = entries.get(move.key);
            if (entry?.state !== "loading" || entry.paused) return;
            entry.paused = true;
            entry.controller.abort();
            return;
        }
        // After the new position has come in, which replaces the entry
        void Promise.resolve(deps.breathe?.()).then(() => {
            for (const [key, entry] of entries) {
                if (entry.paused && entry.state === "loading") {
                    start(key, entry.question);
                }
            }
        });
    });

    return {
        update(questions: Question[], nextMapData: MapArea | null) {
            const newMap = nextMapData !== mapData;
            if (newMap) mapId++;
            mapData = nextMapData;
            source = questions;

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
            destroyed = true;
            clearTimeout(waiting);
            stopListening();
            stopMoving?.();
            for (const key of [...entries.keys()]) remove(key);
            mapData = null;
        },
    };
};
