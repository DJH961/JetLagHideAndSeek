import { beforeEach, expect, test } from "vitest";

import {
    autoSave,
    HIDER_KEY,
    hiderMode,
    questions,
    updateQuestionData,
} from "@/lib/context";
import { questionSchema } from "@/maps/schema";

const data = () => questions.get()[0].data as any;

beforeEach(() => {
    autoSave.set(true);
    hiderMode.set(false);
    questions.set([
        questionSchema.parse({
            id: "radius",
            key: 1,
            data: { lat: 49.6, lng: 6.1 },
        }),
    ]);
});

test("replaces identities and notifies the store", () => {
    const before = questions.get();
    let notified = 0;
    const stop = questions.listen(() => notified++);

    updateQuestionData(1, { lat: 49.7 });
    stop();

    expect(notified).toBe(1);
    expect(questions.get()).not.toBe(before);
    expect(questions.get()[0]).not.toBe(before[0]);
    expect(data()).not.toBe(before[0].data);
    expect(data().lat).toBe(49.7);
    expect((before[0].data as any).lat).toBe(49.6);
});

test("never writes invalid numbers", () => {
    for (const lat of [NaN, Infinity, 91, -91, null, undefined]) {
        updateQuestionData(1, { lat });
    }
    updateQuestionData(1, { lng: 181, radius: -1 });

    expect(data().lat).toBe(49.6);
    expect(data().lng).toBe(6.1);
    expect(data().radius).toBe(50);
});

test("with autoSave off the edit is visible but not announced", () => {
    autoSave.set(false);
    const before = questions.get()[0];
    let notified = 0;
    const stop = questions.listen(() => notified++);

    updateQuestionData(1, { lat: 50 });
    stop();

    expect(notified).toBe(0);
    expect(questions.get()[0]).not.toBe(before);
    expect(data().lat).toBe(50);
});

test("updates the hider location and ignores unknown keys", () => {
    hiderMode.set({ latitude: 1, longitude: 2 });
    updateQuestionData(HIDER_KEY, { latitude: 3, longitude: NaN });
    expect(hiderMode.get()).toEqual({ latitude: 3, longitude: 2 });
    expect(updateQuestionData(99, { lat: 1 })).toBe(false);
});
