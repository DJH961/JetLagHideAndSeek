import { abortable, throwIfAborted } from "@/maps/api/abort";

/**
 * A small cache of successful results. Failures and aborts are not kept, and
 * pending work is not shared, so one caller's signal never affects another's.
 */
export const createMemo = <T>(limit = 50) => {
    const cache = new Map<string, T>();
    return async (key: string, compute: () => Promise<T>): Promise<T> => {
        if (cache.has(key)) return cache.get(key)!;
        const value = await compute();
        cache.set(key, value);
        if (cache.size > limit) cache.delete(cache.keys().next().value!);
        return value;
    };
};

/**
 * For long work which the map and the previews ask for at the same time: it is
 * done once per `owner` and key, and stops when nobody waits for it any more.
 */
export const createSharedMemo = <T>(limit = 20) => {
    interface Entry {
        result: Promise<T>;
        controller: AbortController;
        waiting: number;
        done?: boolean;
    }
    const all = new WeakMap<object, Map<string, Entry>>();
    return async (
        owner: object,
        key: string,
        compute: (signal: AbortSignal) => Promise<T>,
        signal?: AbortSignal,
    ): Promise<T> => {
        throwIfAborted(signal);
        let cache = all.get(owner);
        if (!cache) all.set(owner, (cache = new Map()));
        const entries = cache;
        let entry = entries.get(key);
        if (!entry) {
            const controller = new AbortController();
            const added: Entry = {
                result: compute(controller.signal),
                controller,
                waiting: 0,
            };
            entry = added;
            entries.set(key, added);
            const forget = () => {
                if (entries.get(key) === added) entries.delete(key);
            };
            controller.signal.addEventListener("abort", forget);
            added.result.then(() => (added.done = true), forget);
            if (entries.size > limit) {
                entries.delete(entries.keys().next().value!);
            }
        }
        const { result, controller } = entry;
        entry.waiting++;
        try {
            return await abortable(result, signal);
        } finally {
            entry.waiting--;
            if (entry.waiting === 0 && !entry.done) controller.abort();
        }
    };
};
