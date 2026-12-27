import { toast } from "react-toastify";

import { abortable, abortError, throwIfAborted } from "./abort";
import { OverpassError } from "./types";

const HOST_TIMEOUT_MS = 20_000;
const MAX_RETRY_WAIT_MS = 10_000;
const MAX_CONCURRENT = 2;

let active = 0;
const queue: (() => void)[] = [];

const release = () => {
    const next = queue.shift();
    if (next) next();
    else active--;
};

const acquire = (signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
        if (signal.aborted) return reject(abortError());
        if (active < MAX_CONCURRENT) {
            active++;
            return resolve();
        }
        const start = () => {
            signal.removeEventListener("abort", onAbort);
            resolve();
        };
        const onAbort = () => {
            queue.splice(queue.indexOf(start), 1);
            reject(abortError());
        };
        queue.push(start);
        signal.addEventListener("abort", onAbort, { once: true });
    });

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

type Attempt = { response: Response } | { reason: string; retryAfter?: number };

const attemptHost = async (
    url: string,
    signal: AbortSignal,
): Promise<Attempt> => {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, HOST_TIMEOUT_MS);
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
            };
        }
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
        };
    } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
    }
};

/** Tries each URL in turn. Throws OverpassError when all of them fail. */
export const requestOverpass = async (
    urls: string[],
    signal: AbortSignal,
    quiet = false,
): Promise<Response> => {
    let reason = "";
    for (const url of urls) {
        await acquire(signal);
        try {
            for (let attempt = 0; attempt < 2; attempt++) {
                const result = await attemptHost(url, signal);
                if ("response" in result) return result.response;
                reason = result.reason;
                if (result.retryAfter === undefined || attempt > 0) break;
                // Waits in its place: the next one would be refused as well
                await sleep(result.retryAfter, signal);
            }
        } finally {
            release();
        }
    }

    const message = `Could not load data from Overpass (${reason}). Please try again.`;
    if (!quiet) toast.error(message, { toastId: "overpass-error" });
    throw new OverpassError(message);
};
