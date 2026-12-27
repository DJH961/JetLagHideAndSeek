import _ from "lodash";

import { abortable, throwIfAborted } from "./abort";
import { CacheType } from "./types";

const determineQuestionCache = _.memoize(() => caches.open(CacheType.CACHE));
const determineZoneCache = _.memoize(() => caches.open(CacheType.ZONE_CACHE));
const determinePermanentCache = _.memoize(() =>
    caches.open(CacheType.PERMANENT_CACHE),
);

interface InFlight {
    promise: Promise<Response>;
    /** Ends the request with a response obtained another way. */
    supply: (response: Response) => void;
    controller: AbortController;
    waiters: number;
    settled: boolean;
}

const inFlightFetches = new Map<string, InFlight>();

export const determineCache = async (cacheType: CacheType) => {
    switch (cacheType) {
        case CacheType.CACHE:
            return await determineQuestionCache();
        case CacheType.ZONE_CACHE:
            return await determineZoneCache();
        case CacheType.PERMANENT_CACHE:
            return await determinePermanentCache();
    }
};

/** The cached response, or undefined. Never throws. */
export const readCache = async (url: string, cacheType: CacheType) => {
    try {
        const cache = await determineCache(cacheType);
        const response = await cache.match(url);
        if (response && !response.ok) {
            await cache.delete(url);
            return undefined;
        }
        return response?.clone();
    } catch (e) {
        console.log(e); // Probably a caches not supported error
        return undefined;
    }
};

export const writeCache = async (
    url: string,
    response: Response,
    cacheType: CacheType,
) => {
    try {
        const cache = await determineCache(cacheType);
        if (response.ok) await cache.put(url, response.clone());
        else await cache.delete(url);
    } catch (e) {
        console.log(e); // Probably a caches not supported error
    }
};

/** Caches a response and hands it to a request already waiting for it. */
export const supplyCache = async (
    url: string,
    response: Response,
    cacheType: CacheType,
) => {
    inFlightFetches.get(`${cacheType}:${url}`)?.supply(response.clone());
    await writeCache(url, response, cacheType);
};

export const deleteCached = async (url: string, cacheType: CacheType) => {
    try {
        const cache = await determineCache(cacheType);
        await cache.delete(url);
    } catch (e) {
        console.log(e); // Probably a caches not supported error
    }
};

/**
 * Returns the cached response for `url`, or obtains it with `load`. Identical
 * concurrent requests share one `load`, whose signal aborts once every caller
 * has given up.
 */
export const cachedRequest = async (
    url: string,
    cacheType: CacheType,
    load: (signal: AbortSignal) => Promise<Response>,
    { signal }: { signal?: AbortSignal },
) => {
    throwIfAborted(signal);
    const cached = await readCache(url, cacheType);
    throwIfAborted(signal);
    if (cached) return cached;

    const key = `${cacheType}:${url}`;
    let entry = inFlightFetches.get(key);
    if (!entry) {
        const controller = new AbortController();
        const created = { controller, waiters: 0, settled: false } as InFlight;
        const supplied = new Promise<Response>((resolve) => {
            created.supply = resolve;
        });
        created.promise = (async () => {
            try {
                const response = await Promise.race([
                    load(controller.signal),
                    supplied.then((x) => {
                        controller.abort();
                        return x;
                    }),
                ]);
                await writeCache(url, response, cacheType);
                return response;
            } finally {
                created.settled = true;
                if (inFlightFetches.get(key) === created) {
                    inFlightFetches.delete(key);
                }
            }
        })();
        // Every waiter may have left before it fails.
        created.promise.catch(() => {});
        inFlightFetches.set(key, created);
        entry = created;
    }

    entry.waiters++;
    try {
        const response = await abortable(entry.promise, signal);
        return response.clone();
    } finally {
        entry.waiters--;
        if (entry.waiters === 0 && !entry.settled) {
            entry.controller.abort();
            if (inFlightFetches.get(key) === entry) inFlightFetches.delete(key);
        }
    }
};

export const cacheFetch = async (
    url: string,
    /** What is being loaded; the cards show their own progress. */
    _loadingText?: string,
    cacheType: CacheType = CacheType.CACHE,
    signal?: AbortSignal,
) =>
    cachedRequest(url, cacheType, (s) => fetch(url, { signal: s }), {
        signal,
    });

export const clearCache = async (cacheType: CacheType = CacheType.CACHE) => {
    try {
        const cache = await determineCache(cacheType);
        await cache.keys().then((keys) => {
            keys.forEach((key) => {
                cache.delete(key);
            });
        });
    } catch (e) {
        console.log(e); // Probably a caches not supported error
    }
};
