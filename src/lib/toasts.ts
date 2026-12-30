/**
 * No toast outlives its news: none stays past its time, also after the app was
 * in the background, none whose turn comes too late, and only the newest one
 * about a question. One which came up while nobody could see it waits.
 */
import { type Id, toast } from "react-toastify";

import { isAwake, isLooking } from "@/lib/looking";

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

/** Later than this it is no longer news. */
const LATE_MS = 15 * 60_000;

export interface Unseen {
    id: string;
    at: number;
    show: () => void;
}
let unseen: Unseen[] = [];

/** What is still worth showing: only the newest about each question. */
export const worthShowing = (list: Unseen[], now: number) =>
    list.filter(
        ({ id, at }, i) =>
            now - at <= LATE_MS &&
            !isOutdated(id) &&
            !list
                .slice(i + 1)
                .some(
                    (x) =>
                        questionOf(id) && questionOf(x.id) === questionOf(id),
                ),
    );

/**
 * Shows a toast once somebody can see it. One without an id only answers a tap,
 * so it does not wait for a sheet to close.
 */
export const whenSeen = (id: Id | undefined, show: () => void) => {
    if (id === undefined ? isAwake() : isLooking()) {
        show();
        return;
    }
    const name = String(id ?? "");
    unseen = [
        ...unseen.filter((x) => !name || x.id !== name),
        { id: name, at: Date.now(), show },
    ];
};

const showUnseen = () => {
    if (!unseen.length || !isLooking()) return;
    const list = worthShowing(unseen, Date.now());
    unseen = [];
    for (const { show } of list) show();
};

/** Also one which nobody has seen yet. */
export const dropToast = (id: string) => {
    unseen = unseen.filter((x) => x.id !== id);
    toast.dismiss(id);
};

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
        showUnseen();
    };
    const timer = setInterval(() => {
        sweep();
        showUnseen();
    }, 1000);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
        stop();
        clearInterval(timer);
        document.removeEventListener("visibilitychange", onReturn);
    };
};
