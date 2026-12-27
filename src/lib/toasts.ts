/**
 * No toast outlives its news: none stays past its time, also after the app was
 * in the background, none whose turn comes too late, and only the newest one
 * about a question.
 */
import { type Id, toast } from "react-toastify";

const checks = new Map<string, () => boolean>();

/** The toast `id` goes away once `current` is no longer true. */
export const keepWhile = (id: string, current: () => boolean) => {
    checks.set(id, current);
};

export const isOutdated = (id: string) => checks.get(id)?.() === false;

/** `autoClose` of false stays until closed. */
export const isOld = (shownAt: number, autoClose: unknown, now: number) =>
    typeof autoClose === "number" && now - shownAt >= autoClose;

/** The question a toast is about, from ids like `game-<kind>-<key>-<at>`. */
export const questionOf = (id: string) =>
    /^game-[a-z]+-(\d+(?:\.\d+)?(?:e-\d+)?)-/.exec(id)?.[1];

/** Longer than the toast's own timer, which should be the one to close it. */
const GRACE_MS = 1500;

export const startToastSweeper = () => {
    const shown = new Map<Id, { at: number; autoClose: unknown }>();
    const sweep = () => {
        for (const [id, { at, autoClose }] of shown) {
            const old = isOld(at + GRACE_MS, autoClose, Date.now());
            if (old || isOutdated(String(id))) toast.dismiss(id);
        }
    };
    const stop = toast.onChange((item) => {
        if (item.status === "removed") {
            shown.delete(item.id);
            return;
        }
        const props = (item.content as any)?.props?.toastProps;
        const about = questionOf(String(item.id));
        if (about !== undefined && item.status === "added") {
            for (const id of shown.keys()) {
                if (id !== item.id && questionOf(String(id)) === about) {
                    setTimeout(() => toast.dismiss(id));
                }
            }
        }
        shown.set(item.id, {
            at: Date.now(),
            // Plain text has no props; errors may be told to stay
            autoClose: props
                ? props.autoClose
                : item.type === "error"
                  ? false
                  : 8000,
        });
        // Its turn may have come too late
        setTimeout(sweep);
    });
    const onReturn = () => {
        if (document.visibilityState !== "visible") return;
        // What waited for its turn is old news by now
        toast.clearWaitingQueue();
        sweep();
    };
    const timer = setInterval(sweep, 1000);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
        stop();
        clearInterval(timer);
        document.removeEventListener("visibilitychange", onReturn);
    };
};
