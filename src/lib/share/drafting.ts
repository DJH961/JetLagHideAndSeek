/**
 * Seekers in a room working on the same drafts: who is moving what, whose edit
 * was replaced, and what is new. Only for seekers. `roomSession.ts` lets nothing
 * of this out of, or into, the phone of a hider. No React.
 */
import { atom } from "nanostores";

import { addQuestion, questions, updateQuestionData } from "@/lib/context";
import { hider } from "@/lib/hider";
import { heldPins, movingPin, type PinMove } from "@/lib/pinMove";
import type { Question } from "@/maps/schema";

import { roundCount } from "./gameEvents";
import { stageOf } from "./gameRoom";
import type { Touch } from "./live";
import { draftHooks, room, sendTouch } from "./roomSession";

export type { Touch };

export interface Overtaken {
    /** Of the question. */
    key: number;
    /** Name of the seeker whose later edit stands. */
    by: string;
    /** What was replaced, by field of `data`. */
    lost: Record<string, unknown>;
    fields: string[];
}

/**
 * What the other seekers are doing now, by `${key}:${control}`. Once the change
 * has arrived it stays a little, without a place: they may not be done yet.
 */
export const touches = atom<Record<string, Touch>>({});
export const overtaken = atom<Overtaken[]>([]);
/** A draft another seeker just added. */
export const arrived = atom<{ key: number; by: string } | null>(null);

/** A touch without another after it is over. */
export const TOUCH_GONE_MS = 5000;
/** A finger which holds still still holds the pin. */
const REPEAT_MS = 2000;

/** So long after the last sign of another seeker a draft counts as quiet. */
export const QUIET_MS = 2500;
const theirsAt = new Map<number, number>();
/** Milliseconds until another seeker is likely done with a draft; 0 if so. */
export const busyFor = (key: number) =>
    Math.max(0, (theirsAt.get(key) ?? -Infinity) + QUIET_MS - Date.now());

const draftOf = (key: number) =>
    questions.get().find((q) => q.key === key && stageOf(q) === "draft");

/* Mine */

/** Tells the others what this seeker is changing; may be called on every move. */
export const touch = (
    key: number,
    control: string,
    position?: { lat: number; lng: number },
) => {
    // My own change is shown at once
    theirsAt.delete(key);
    sendTouch({
        key,
        control,
        ...(position && { lat: position.lat, lng: position.lng }),
    });
};

/** Let go without a change: the others see it end at once. */
export const release = (key: number, control: string) =>
    sendTouch({ key, control, released: true });

const controlOf = ({ pin }: PinMove) => `pin${pin ?? ""}`;
const touchPin = (move: PinMove) => touch(move.key, controlOf(move), move);

let repeat: ReturnType<typeof setInterval> | undefined;
movingPin.listen((move, old) => {
    if (move) {
        touchPin(move);
        repeat ??= setInterval(() => {
            const current = movingPin.get();
            if (current) [current, ...heldPins.get()].forEach(touchPin);
        }, REPEAT_MS);
        return;
    }
    clearInterval(repeat);
    repeat = undefined;
    if (!old) return;
    const data = draftOf(old.key)?.data as Record<string, unknown> | undefined;
    const { pin = "", lat, lng } = old;
    // Where it was put arrives with the next sync, and only then the mark goes
    const isPut = data?.[`lat${pin}`] === lat && data[`lng${pin}`] === lng;
    if (!isPut) release(old.key, controlOf(old));
});

/* Theirs */

const timers = new Map<string, ReturnType<typeof setTimeout>>();

const forget = (ids: string[]) => {
    const next = { ...touches.get() };
    for (const id of ids) {
        clearTimeout(timers.get(id));
        timers.delete(id);
        delete next[id];
    }
    if (ids.length) touches.set(next);
};

const keep = (id: string, theirs: Touch) => {
    clearTimeout(timers.get(id));
    timers.set(
        id,
        setTimeout(() => forget([id]), TOUCH_GONE_MS),
    );
    touches.set({ ...touches.get(), [id]: theirs });
};

draftHooks.touch = (theirs) => {
    const id = `${theirs.key}:${theirs.control}`;
    const known = touches.get()[id];
    if (theirs.released) {
        theirsAt.delete(theirs.key);
        if (known?.clientId === theirs.clientId) forget([id]);
        return;
    }
    // Sent before the question was, or before this phone has heard of it
    if (!draftOf(theirs.key)) return;
    theirsAt.set(theirs.key, Date.now());
    keep(id, theirs);
};

draftHooks.changed = ({ key, by, clientId, added, lost }) => {
    if (!added) theirsAt.set(key, Date.now());
    for (const [id, theirs] of Object.entries(touches.get())) {
        if (theirs.key !== key || theirs.clientId !== clientId) continue;
        // The pin itself is there now
        const rest = { ...theirs };
        delete rest.lat;
        delete rest.lng;
        keep(id, rest);
    }
    if (added) arrived.set({ key, by });
    const old = overtaken.get().find((o) => o.key === key);
    if (!Object.keys(lost).length) return;
    const all = { ...old?.lost, ...lost };
    overtaken.set([
        ...overtaken.get().filter((o) => o !== old),
        { key, by, lost: all, fields: Object.keys(all) },
    ]);
};

export const dismissLost = (key: number) =>
    overtaken.set(overtaken.get().filter((o) => o.key !== key));

/** Puts this seeker's edit back, as a new edit. Nothing once it was sent. */
export const restoreLost = (key: number) => {
    const found = overtaken.get().find((o) => o.key === key);
    if (found && draftOf(key)) updateQuestionData(key, found.lost);
    dismissLost(key);
};

/* Drafts */

/**
 * A second draft next to this one, for whoever wants to try something else.
 * Returns its key.
 */
export const copyDraft = (key: number): number | null => {
    const question = draftOf(key);
    if (!question) return null;
    const { endAtStart, ...data } = structuredClone(question.data) as any;
    // So that it gets its own
    for (const field of ["color", "colorA", "colorB", "pinLocked"]) {
        delete data[field];
    }
    const made = addQuestion({
        id: question.id,
        key: Math.random(),
        data: {
            ...data,
            // During a thermometer the end pin is kept here
            ...(endAtStart && { latB: endAtStart.lat, lngB: endAtStart.lng }),
            drag: true,
            collapsed: false,
            hidden: false,
        },
    } as any);
    const list = questions.get().filter((q) => q.key !== made);
    const copy = questions.get().find((q) => q.key === made)!;
    const at = list.findIndex((q) => q.key === key) + 1;
    questions.set([...list.slice(0, at), copy, ...list.slice(at)]);
    return made;
};

/* The end of it */

const clear = () => {
    theirsAt.clear();
    forget(Object.keys(touches.get()));
    if (overtaken.get().length) overtaken.set([]);
    arrived.set(null);
};
room.listen((session, old) => {
    if (session?.id !== old?.id) clear();
});
hider.listen(({ enabled }, old) => {
    if (enabled !== old?.enabled) clear();
});
roundCount.listen(clear);
/** Sending the start: an aim offered again would become the real end. */
const dropAims = (all: readonly Question[], before: readonly Question[]) => {
    const aim = (list: readonly Question[], key: number) =>
        (list.find((q) => q.key === key)?.data as any)?.endAtStart;
    const next = overtaken.get().flatMap((o) => {
        if (!("latB" in o.lost) || !aim(all, o.key) || aim(before, o.key)) {
            return [o];
        }
        const lost = { ...o.lost };
        delete lost.latB;
        delete lost.lngB;
        const fields = Object.keys(lost);
        return fields.length ? [{ ...o, lost, fields }] : [];
    });
    const old = overtaken.get();
    if (next.length !== old.length || next.some((o, i) => o !== old[i])) {
        overtaken.set(next);
    }
};
questions.listen((all, before) => {
    dropAims(all, before ?? []);
    const left = overtaken
        .get()
        .filter((o) => all.some((q) => q.key === o.key));
    if (left.length !== overtaken.get().length) overtaken.set(left);
    // Sent or deleted, nobody is changing it any more
    forget(
        Object.entries(touches.get())
            .filter(([, t]) => !draftOf(t.key))
            .map(([id]) => id),
    );
});
