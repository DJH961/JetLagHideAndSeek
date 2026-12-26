import { OverpassError } from "./types";

export const abortError = () =>
    new DOMException("The operation was aborted", "AbortError");

export const throwIfAborted = (signal?: AbortSignal) => {
    if (signal?.aborted) throw abortError();
};

/** Rejects with an AbortError as soon as `signal` aborts. */
export const abortable = <T>(
    promise: Promise<T>,
    signal?: AbortSignal,
): Promise<T> => {
    if (!signal) return promise;
    return new Promise<T>((resolve, reject) => {
        const onAbort = () => reject(abortError());
        if (signal.aborted) onAbort();
        else signal.addEventListener("abort", onAbort, { once: true });
        promise.then(
            (value) => {
                signal.removeEventListener("abort", onAbort);
                resolve(value);
            },
            (error) => {
                signal.removeEventListener("abort", onAbort);
                reject(error);
            },
        );
    });
};

/** Re-throws errors which must never be mistaken for "nothing found". */
export const rethrowLoadFailure = (error: unknown) => {
    if (
        error instanceof OverpassError ||
        (error as { name?: string } | null)?.name === "AbortError"
    ) {
        throw error;
    }
};
