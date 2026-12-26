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
