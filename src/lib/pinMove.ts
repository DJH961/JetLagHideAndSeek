/**
 * A pin being placed. The question itself is only updated once the pin has
 * rested for a moment, so that nothing heavy runs while the user still moves it.
 */
import { atom } from "nanostores";

import { focusedQuestion, panel } from "@/lib/appearance";
import {
    questions,
    triggerLocalRefresh,
    updateQuestionData,
} from "@/lib/context";
import { nextTask } from "@/lib/nextTask";
import { throwIfAborted } from "@/maps/api/abort";

export interface PinMove {
    key: number;
    /** Which of the two pins of a thermometer. */
    pin?: "A" | "B";
    lat: number;
    lng: number;
}

/** How long a dropped pin rests before the question is updated. */
export const SETTLE_MS = 1200;

/** The pin touched last, while it is not written yet. */
export const movingPin = atom<PinMove | null>(null);
/** Pins moved just before, written together with `movingPin`. */
export const heldPins = atom<PinMove[]>([]);
export const isPinMoving = () => movingPin.get() !== null;

const samePin = (a: PinMove, b: { key: number; pin?: "A" | "B" }) =>
    a.key === b.key && a.pin === b.pin;

export const pendingPosition = (
    key: number,
    pin: "A" | "B" | undefined,
    moving: PinMove | null = movingPin.get(),
    held: PinMove[] = heldPins.get(),
) =>
    [moving, ...held].find((move) => move && samePin(move, { key, pin })) ??
    null;

const isValid = (lat: number, lng: number) =>
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180;

const fields = (pin?: "A" | "B") => [`lat${pin ?? ""}`, `lng${pin ?? ""}`];

/** What the question says, or null when the pin can no longer be moved. */
const stored = (key: number, pin?: "A" | "B") => {
    const data = questions.get().find((q) => q.key === key)?.data as any;
    if (!data?.drag) return null;
    return fields(pin)
        .map((field) => data[field])
        .join();
};

const origins = new Map<string, string | null>();
const idOf = (move: { key: number; pin?: "A" | "B" }) =>
    `${move.key}${move.pin ?? ""}`;

let timer: ReturnType<typeof setTimeout> | undefined;
let dragging = false;
let element: Element | null = null;

/** Typed values waiting in the same way, by whoever typed them. */
const deferred = new Map<
    object,
    { timer: ReturnType<typeof setTimeout>; run: () => void }
>();

/* Commit at once */

let detach: (() => void) | null = null;

const attach = () => {
    if (detach) return;
    const stops = [
        focusedQuestion.listen(() => commitPinMove()),
        panel.listen(() => commitPinMove()),
        // Someone else moved, locked or deleted the question: theirs wins
        questions.listen(() => dropOutdated()),
        triggerLocalRefresh.listen(() => dropOutdated()),
    ];
    if (typeof document !== "undefined") {
        // Before the tap reaches its button, so that it reads the new position
        const onClick = (event: Event) => {
            if (element?.contains(event.target as Node)) return;
            commitPinMove();
        };
        const onHide = () => {
            if (document.visibilityState === "hidden") commitPinMove();
        };
        const onLeave = () => commitPinMove();
        document.addEventListener("click", onClick, true);
        document.addEventListener("visibilitychange", onHide);
        window.addEventListener("pagehide", onLeave);
        stops.push(
            () => document.removeEventListener("click", onClick, true),
            () => document.removeEventListener("visibilitychange", onHide),
            () => window.removeEventListener("pagehide", onLeave),
        );
    }
    detach = () => stops.forEach((stop) => stop());
};

const detachWhenIdle = () => {
    if (isPinMoving() || deferred.size > 0) return;
    detach?.();
    detach = null;
};

const clear = () => {
    clearTimeout(timer);
    dragging = false;
    element = null;
    origins.clear();
    heldPins.set([]);
    movingPin.set(null);
    detachWhenIdle();
};

const dropOutdated = () => {
    const current = movingPin.get();
    if (!current) return;
    // With the finger still on it, mine is the later edit; unless it is locked
    // or gone. Else the pin would stay on the map where nobody has it
    const now = stored(current.key, current.pin);
    if (dragging && now !== null) origins.set(idOf(current), now);
    const valid = (move: PinMove) =>
        stored(move.key, move.pin) === origins.get(idOf(move));
    const held = heldPins.get().filter(valid);
    if (held.length !== heldPins.get().length) heldPins.set(held);
    if (valid(current)) return;
    const next = held.pop();
    if (!next) return clear();
    clearTimeout(timer);
    dragging = false;
    heldPins.set(held);
    movingPin.set(next);
    timer = setTimeout(commitPinMove, SETTLE_MS);
};

/** Writes everything pending into the questions, now. */
export const commitPinMove = () => {
    for (const id of [...deferred.keys()]) flushDeferred(id);
    const current = movingPin.get();
    if (!current) return;
    const moves = [...heldPins.get(), current].filter(
        (move) => stored(move.key, move.pin) === origins.get(idOf(move)),
    );
    // Stop watching first: these writes are our own
    detach?.();
    detach = null;
    clearTimeout(timer);
    // While `movingPin` is still set, so that listeners keep waiting
    for (const { key, pin, lat, lng } of moves) {
        const [latField, lngField] = fields(pin);
        updateQuestionData(key, { [latField]: lat, [lngField]: lng });
    }
    clear();
};

/* The drag */

export const startPinMove = (move: PinMove, target: Element | null = null) => {
    if (!isValid(move.lat, move.lng)) return;
    for (const id of [...deferred.keys()]) flushDeferred(id);
    clearTimeout(timer);
    const current = movingPin.get();
    const held = heldPins.get().filter((other) => !samePin(other, move));
    if (current && !samePin(current, move)) held.push(current);
    const id = idOf(move);
    if (!origins.has(id)) origins.set(id, stored(move.key, move.pin));
    dragging = true;
    element = target;
    heldPins.set(held);
    movingPin.set(move);
    attach();
};

export const dragPin = (lat: number, lng: number) => {
    const current = movingPin.get();
    if (current && isValid(lat, lng)) movingPin.set({ ...current, lat, lng });
};

export const endPinMove = (lat: number, lng: number) => {
    if (!isPinMoving()) return;
    dragPin(lat, lng);
    dragging = false;
    clearTimeout(timer);
    timer = setTimeout(commitPinMove, SETTLE_MS);
};

/** A finger on a waiting pin: it may be moved again. */
export const holdPinMove = (key: number, pin?: "A" | "B") => {
    if (!pendingPosition(key, pin)) return false;
    clearTimeout(timer);
    return true;
};

export const releasePinMove = () => {
    if (!isPinMoving() || dragging) return;
    clearTimeout(timer);
    timer = setTimeout(commitPinMove, SETTLE_MS);
};

/* Typed values */

export const flushDeferred = (id: object) => {
    const entry = deferred.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    deferred.delete(id);
    detachWhenIdle();
    entry.run();
};

/** Runs the latest `run` for this `id` once typing rests. */
export const deferCommit = (id: object, run: () => void) => {
    clearTimeout(deferred.get(id)?.timer);
    deferred.set(id, {
        run,
        timer: setTimeout(() => flushDeferred(id), SETTLE_MS),
    });
    attach();
};

/* For heavy work */

const settled = (signal?: AbortSignal) =>
    new Promise<void>((resolve) => {
        const done = () => {
            stop();
            signal?.removeEventListener("abort", done);
            resolve();
        };
        const stop = movingPin.listen((move) => {
            if (!move) done();
        });
        signal?.addEventListener("abort", done);
    });

/**
 * Call between heavy steps: lets the browser draw and take input, waits while
 * a pin is being placed, and throws once `signal` has aborted.
 */
export const breathe = async (signal?: AbortSignal) => {
    if (typeof window !== "undefined") {
        await nextTask();
    }
    while (isPinMoving() && !signal?.aborted) await settled(signal);
    throwIfAborted(signal);
};
