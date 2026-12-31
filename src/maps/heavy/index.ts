/**
 * Runs heavy map work beside the page, so that the phone stays usable. One job
 * at a time; one which nobody waits for any more is stopped.
 */
import type { Feature } from "geojson";

import { throwIfAborted } from "@/maps/api/abort";

import type { Jobs, Kept } from "./jobs";

interface Waiting {
    job: string;
    args: () => unknown[];
    signal?: AbortSignal;
    resolve: (value: any) => void;
    reject: (error: unknown) => void;
}

let worker: Worker | null = null;
let running: Waiting | null = null;
const queue: Waiting[] = [];

const ids = new WeakMap<object, number>();
let lastId = 0;
/** Lists the worker has already, the newest last; as many as it keeps. */
let sent: number[] = [];
const KEPT = 4;

const stop = () => {
    worker?.terminate();
    worker = null;
    sent = [];
};

const finish = (use: (waiting: Waiting) => void) => {
    const done = running;
    running = null;
    if (done) use(done);
    next();
};

const start = () => {
    const made = new Worker(new URL("./worker.ts", import.meta.url), {
        type: "module",
    });
    made.onmessage = ({ data }) =>
        finish((x) =>
            "error" in data
                ? x.reject(new Error(data.error))
                : x.resolve(data.result),
        );
    made.onerror = () => {
        stop();
        finish((x) => x.reject(new Error("The map could not be worked out.")));
    };
    return made;
};

const next = () => {
    if (running) return;
    const waiting = queue.shift();
    if (!waiting) return;
    if (waiting.signal?.aborted) return next();
    running = waiting;
    worker ??= start();
    worker.postMessage({ job: waiting.job, args: waiting.args() });
};

const abort = (waiting: Waiting) => {
    waiting.reject(waiting.signal!.reason);
    if (running !== waiting) return;
    running = null;
    stop();
    next();
};

type Args<K extends keyof Jobs> = Parameters<Jobs[K]>;
type Result<K extends keyof Jobs> = ReturnType<Jobs[K]>;

const run = async <K extends keyof Jobs>(
    job: K,
    args: () => Args<K>,
    signal?: AbortSignal,
): Promise<Result<K>> => {
    throwIfAborted(signal);
    if (typeof Worker === "undefined") {
        const { jobs } = await import("./jobs");
        return (jobs[job] as any)(...args());
    }
    return new Promise<Result<K>>((resolve, reject) => {
        const waiting: Waiting = { job, args, signal, resolve, reject };
        signal?.addEventListener("abort", () => abort(waiting), { once: true });
        queue.push(waiting);
        next();
    });
};

export const inBackground = <
    K extends "landAt" | "landBetween" | "lowLand" | "nearestAt" | "toFeatures",
>(
    job: K,
    args: Args<K>,
    signal?: AbortSignal,
) => run(job, () => args, signal);

/** Decided as the job starts, since a stopped worker has forgotten all. */
const keptOf = (features: Feature<any>[]): Kept => {
    let id = ids.get(features);
    if (id === undefined) ids.set(features, (id = ++lastId));
    if (typeof Worker !== "undefined" && sent.includes(id)) return { id };
    sent = [...sent, id].slice(-KEPT);
    return { id, features };
};

export const splitInBackground = (
    features: Feature<any>[],
    at: { lat: number; lng: number },
    area: Args<"splitByDistance">[2],
    signal?: AbortSignal,
) =>
    run(
        "splitByDistance",
        () => [keptOf(features), { lat: at.lat, lng: at.lng }, area],
        signal,
    );

/** Metres from each spot to the nearest shape. */
export const metresInBackground = (
    features: Feature<any>[],
    spots: { lat: number; lng: number }[],
    signal?: AbortSignal,
) =>
    run(
        "metresToNearest",
        () => [keptOf(features), spots.map(({ lat, lng }) => ({ lat, lng }))],
        signal,
    );

/** As `splitInBackground`, by the way to the next country. */
export const splitByForeignInBackground = (
    lands: Feature<any>[],
    at: { lat: number; lng: number },
    area: Args<"splitByForeign">[2],
    signal?: AbortSignal,
) =>
    run(
        "splitByForeign",
        () => [keptOf(lands), { lat: at.lat, lng: at.lng }, area],
        signal,
    );

/** Metres from each spot to the next country. */
export const metresToForeignInBackground = (
    lands: Feature<any>[],
    spots: { lat: number; lng: number }[],
    signal?: AbortSignal,
) =>
    run(
        "metresToForeign",
        () => [keptOf(lands), spots.map(({ lat, lng }) => ({ lat, lng }))],
        signal,
    );
