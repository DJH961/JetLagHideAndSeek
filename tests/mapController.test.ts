import { beforeEach, describe, expect, test } from "vitest";

import {
    createMapController,
    type MapControllerDeps,
    type MapSnapshot,
} from "@/lib/mapController";
import {
    cancelQuestion,
    questionStatus,
    retryQuestion,
} from "@/lib/questionStatus";

const mapData: any = { type: "FeatureCollection", features: [] };

const question = (key: number, extra: object = {}): any => ({
    id: "radius",
    key,
    data: { lat: key, lng: 0, drag: true, hidden: false, ...extra },
});

const tick = () => new Promise((resolve) => setTimeout(resolve));

const setup = (deps: Partial<MapControllerDeps> = {}) => {
    const calls: {
        question: any;
        signal: AbortSignal;
        resolve: (area: any) => void;
        reject: (error: Error) => void;
    }[] = [];
    const snapshots: MapSnapshot[] = [];
    const controller = createMapController(
        {
            computeArea: (q, _mapData, signal) =>
                new Promise((resolve, reject) =>
                    calls.push({ question: q, signal, resolve, reject }),
                ),
            combine: (_mapData, areas) => areas as any,
            ...deps,
        },
        {
            onChange: (s) => snapshots.push(s),
        },
    );
    const last = () => snapshots[snapshots.length - 1];
    return { controller, calls, last };
};

describe("map controller", () => {
    beforeEach(() => questionStatus.set({}));

    test("computes concurrently and reports each result", async () => {
        const { controller, calls, last } = setup();
        controller.update([question(1), question(2)], mapData);

        expect(calls).toHaveLength(2);
        expect(questionStatus.get()[1]).toEqual({ state: "loading" });

        calls[1].resolve("b");
        await tick();
        expect(last().area).toEqual(["b"]);
        expect(last().pending).toBe(1);
        expect(questionStatus.get()[2]).toBeUndefined();
        controller.destroy();
    });

    test("newest change wins", async () => {
        const { controller, calls, last } = setup();
        controller.update([question(1)], mapData);
        calls[0].resolve("old");
        await tick();

        controller.update([question(1, { lat: 5 })], mapData);
        // The previous area is not shown while recomputing
        expect(last().area).toEqual([]);

        controller.update([question(1, { lat: 6 })], mapData);
        expect(calls[1].signal.aborted).toBe(true);
        calls[2].resolve("new");
        calls[1].resolve("stale");
        await tick();
        expect(last().area).toEqual(["new"]);
        controller.destroy();
    });

    test("unchanged and cosmetic changes are not recomputed", () => {
        const { controller, calls } = setup();
        controller.update([question(1)], mapData);
        controller.update(
            [question(1, { color: "red", drag: false })],
            mapData,
        );
        expect(calls).toHaveLength(1);
        controller.destroy();
    });

    test("cancel affects one question, retry reruns it", async () => {
        const { controller, calls, last } = setup();
        controller.update([question(1), question(2)], mapData);

        cancelQuestion(1);
        expect(calls[0].signal.aborted).toBe(true);
        expect(calls[1].signal.aborted).toBe(false);
        expect(questionStatus.get()[1]).toEqual({ state: "cancelled" });

        retryQuestion(1);
        expect(calls).toHaveLength(3);
        calls[2].resolve("a");
        calls[1].resolve("b");
        await tick();
        expect(last().area).toEqual(["a", "b"]);
        controller.destroy();
    });

    test("a failure removes nothing", async () => {
        const { controller, calls, last } = setup();
        controller.update([question(1), question(2)], mapData);
        calls[0].reject(new Error("Overpass down"));
        calls[1].resolve("b");
        await tick();

        expect(last().area).toEqual(["b"]);
        expect(questionStatus.get()[1]).toEqual({
            state: "error",
            message: "Overpass down",
        });
        controller.destroy();
    });

    test("delete while loading aborts and clears the status", async () => {
        const { controller, calls, last } = setup();
        controller.update([question(1)], mapData);
        controller.update([], mapData);
        calls[0].resolve("a");
        await tick();

        expect(calls[0].signal.aborted).toBe(true);
        expect(questionStatus.get()).toEqual({});
        expect(last().area).toEqual([]);
        controller.destroy();
    });

    test("reports an empty result", async () => {
        const { controller, calls, last } = setup();
        controller.update([question(1)], mapData);
        calls[0].resolve(null);
        await tick();
        expect(last().area).toBeNull();
        controller.destroy();
    });

    test("combines in steps, and drops what a newer result outdates", async () => {
        const waiting: {
            areas: any;
            signal: AbortSignal;
            finish: (area: any) => void;
        }[] = [];
        const { controller, calls, last } = setup({
            breathe: async () => {},
            combine: () => {
                throw new Error("at once");
            },
            combineSoftly: (_mapData, areas, signal) =>
                new Promise((finish) =>
                    waiting.push({ areas, signal, finish }),
                ),
        });
        controller.update([question(1), question(2)], mapData);
        await tick();
        waiting.splice(0).forEach((x) => x.finish("none"));
        await tick();
        calls[0].resolve("a");
        await tick();
        expect(waiting.map((x) => x.areas)).toEqual([["a"]]);
        calls[1].resolve("b");
        await tick();
        expect(waiting[0].signal.aborted).toBe(true);
        expect(waiting[1].areas).toEqual(["a", "b"]);
        waiting[1].finish("both");
        waiting[0].finish("old");
        await tick();
        expect(last().area).toBe("both");
        expect(last().pending).toBe(0);

        // Nothing is left: no need to combine
        controller.update([question(1), question(2, { lat: 9 })], mapData);
        await tick();
        waiting.splice(0).forEach((x) => x.finish("a"));
        calls[2].resolve(null);
        await tick();
        expect(waiting).toHaveLength(0);
        expect(last().area).toBeNull();
        controller.destroy();
    });
});
