/** Long work which stops now and then, at each `yield`. */
export type Steps<T> = Generator<void, T, void>;

/** Without a stop, where the result is needed at once. */
export const atOnce = <T>(steps: Steps<T>): T => {
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
};

/** `pause` decides at each stop whether the page may react first. */
export const inSteps = async <T>(
    steps: Steps<T>,
    pause: () => Promise<void> | void,
): Promise<T> => {
    let step = steps.next();
    while (!step.done) {
        await pause();
        step = steps.next();
    }
    return step.value;
};
