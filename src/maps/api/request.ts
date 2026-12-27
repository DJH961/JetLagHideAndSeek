import _ from "lodash";
import { toast } from "react-toastify";

import { abortable, abortError, throwIfAborted } from "./abort";
import { OverpassError, type Priority } from "./types";

const HOST_TIMEOUT_MS = 20_000;
const MAX_RETRY_WAIT_MS = 10_000;
/** Without an answer for so long, the next host is asked as well. */
const NEXT_HOST_MS = 5_000;
/** A host which failed or was slow is asked last for so long. */
const TROUBLE_MS = 3 * 60_000;
const MAX_CONCURRENT = 2;

/* Who goes first */

const active = { core: 0, normal: 0, low: 0 };
const queue: { priority: Priority; start: () => void }[] = [];

/**
 * The game area and its stations go before all others and have a place of
 * their own; what is only nice to have never takes both places.
 */
const hasRoom = (priority: Priority) => {
    const all = active.core + active.normal + active.low;
    if (priority === "core") return all <= MAX_CONCURRENT;
    if (priority === "low" && active.low > 0) return false;
    return all < MAX_CONCURRENT;
};

const ORDER: Priority[] = ["core", "normal", "low"];

const startWaiting = () => {
    for (const priority of ORDER) {
        while (hasRoom(priority)) {
            const index = queue.findIndex((x) => x.priority === priority);
            if (index < 0) break;
            const [next] = queue.splice(index, 1);
            active[priority]++;
            next.start();
        }
    }
};

const release = (priority: Priority) => {
    active[priority]--;
    startWaiting();
};

const acquire = (priority: Priority, signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
        if (signal.aborted) return reject(abortError());
        const entry = {
            priority,
            start: () => {
                signal.removeEventListener("abort", onAbort);
                resolve();
            },
        };
        const onAbort = () => {
            const index = queue.indexOf(entry);
            if (index >= 0) queue.splice(index, 1);
            reject(abortError());
        };
        signal.addEventListener("abort", onAbort, { once: true });
        queue.push(entry);
        startWaiting();
    });

/* Hosts in trouble */

const trouble = new Map<string, number>();
const hostOf = (url: string) => url.split("?")[0];

const inTrouble = (url: string) =>
    (trouble.get(hostOf(url)) ?? 0) > Date.now();

const markTrouble = (url: string) =>
    trouble.set(hostOf(url), Date.now() + TROUBLE_MS);

/** For tests. */
export const forgetTrouble = () => trouble.clear();

const sleep = async (ms: number, signal: AbortSignal) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        await abortable(
            new Promise<void>((resolve) => {
                timer = setTimeout(resolve, ms);
            }),
            signal,
        );
    } finally {
        clearTimeout(timer);
    }
};

/** Overpass reports some failures inside a successful response. */
export const hasRuntimeError = (data: any) =>
    typeof data?.remark === "string" &&
    /runtime error|timed out|timeout/i.test(data.remark);

const retryDelay = (header: string | null) => {
    if (header === null) return 1000;
    const seconds = Number(header);
    const ms = Number.isFinite(seconds)
        ? seconds * 1000
        : Date.parse(header) - Date.now();
    return Math.min(MAX_RETRY_WAIT_MS, Math.max(0, ms || 0));
};

type Attempt =
    | { response: Response }
    | {
          reason: string;
          retryAfter?: number;
          /** The host itself does not work, whatever it is asked. */
          down?: boolean;
      };

const attemptHost = async (
    url: string,
    signal: AbortSignal,
    /** The host has the answer; what is left is the way here. */
    onSending: () => void,
): Promise<Attempt> => {
    const controller = new AbortController();
    let timedOut = false;
    const giveUp = () => {
        timedOut = true;
        controller.abort();
    };
    let timer = setTimeout(giveUp, HOST_TIMEOUT_MS);
    const onAbort = () => controller.abort();
    signal.addEventListener("abort", onAbort);

    const run = async (): Promise<Attempt> => {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) {
            return {
                reason: `${response.status} ${response.statusText}`.trim(),
                retryAfter:
                    response.status === 429
                        ? retryDelay(response.headers.get("Retry-After"))
                        : undefined,
                down: response.status >= 500,
            };
        }
        // A slow phone gets its own time for a long answer
        clearTimeout(timer);
        timer = setTimeout(giveUp, HOST_TIMEOUT_MS);
        onSending();
        const text = await response.text();
        const data = JSON.parse(text);
        if (hasRuntimeError(data)) return { reason: data.remark };
        return {
            response: new Response(text, {
                status: 200,
                headers: { "Content-Type": "application/json" },
            }),
        };
    };

    try {
        return await abortable(run(), controller.signal);
    } catch (error) {
        throwIfAborted(signal);
        return {
            reason: timedOut
                ? "timed out"
                : error instanceof SyntaxError
                  ? "invalid response"
                  : "network error",
            down: !(error instanceof SyntaxError),
        };
    } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
    }
};

/** One host, once more after the time it asks for. */
const askHost = async (
    url: string,
    signal: AbortSignal,
    onSending: () => void,
) => {
    const first = await attemptHost(url, signal, onSending);
    if ("response" in first || first.retryAfter === undefined) return first;
    // Waits in its place: the next one would be refused as well
    await sleep(first.retryAfter, signal);
    return attemptHost(url, signal, onSending);
};

/**
 * The first usable answer. The next host is asked as soon as one fails, or
 * beside it when it takes long.
 */
const firstAnswer = (urls: string[], signal: AbortSignal) =>
    new Promise<Response>((resolve, reject) => {
        const waiting = _.sortBy(urls, inTrouble);
        const running = new Map<string, AbortController>();
        const sending = new Set<string>();
        let timer: ReturnType<typeof setTimeout> | undefined;
        let over = false;

        const finish = () => {
            over = true;
            clearTimeout(timer);
            signal.removeEventListener("abort", onAbort);
            running.forEach((controller) => controller.abort());
        };
        const onAbort = () => {
            finish();
            reject(abortError());
        };
        const next = () => {
            clearTimeout(timer);
            const url = waiting.shift();
            if (!url) return;
            const controller = new AbortController();
            running.set(url, controller);
            timer = setTimeout(next, NEXT_HOST_MS);
            const onSending = () => {
                sending.add(url);
                // Another download would only slow this one down
                clearTimeout(timer);
            };
            askHost(url, controller.signal, onSending).then(
                (result) => {
                    if (over) return;
                    // Those asked before it and still running are slow
                    const asked = [...running.keys()];
                    const slower = asked
                        .slice(0, asked.indexOf(url))
                        .filter((other) => !sending.has(other));
                    running.delete(url);
                    if ("response" in result) {
                        trouble.delete(hostOf(url));
                        slower.forEach(markTrouble);
                        finish();
                        resolve(result.response);
                        return;
                    }
                    if (result.down) markTrouble(url);
                    if (waiting.length) return next();
                    if (running.size) return;
                    finish();
                    reject(new Error(result.reason));
                },
                (error) => {
                    if (over) return;
                    finish();
                    reject(error);
                },
            );
        };
        if (signal.aborted) return reject(abortError());
        signal.addEventListener("abort", onAbort, { once: true });
        next();
    });

/** Asks the hosts for one answer. Throws OverpassError when all of them fail. */
export const requestOverpass = async (
    urls: string[],
    signal: AbortSignal,
    { quiet = false, priority = "normal" as Priority } = {},
): Promise<Response> => {
    await acquire(priority, signal);
    try {
        return await firstAnswer(urls, signal);
    } catch (error) {
        throwIfAborted(signal);
        const message = `Could not load data from Overpass (${(error as Error).message}). Please try again.`;
        if (!quiet) toast.error(message, { toastId: "overpass-error" });
        throw new OverpassError(message);
    } finally {
        release(priority);
    }
};
