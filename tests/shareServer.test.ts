import { expect, test } from "vitest";

import {
    applyChanges,
    isAllowedOrigin,
    MAX_ROOM_ENTRIES,
    parseSyncRequest,
    shouldWritePresence,
    visibleClients,
} from "../worker/src/logic";

const entry = (updatedAt: number, clientId = "a", key = "q:1") => ({
    key,
    updatedAt,
    clientId,
    blob: "x",
});

test("only a greater (updatedAt, clientId) replaces a record", () => {
    const stored = [{ ...entry(100, "b"), rev: 1 }];
    const apply = (change: ReturnType<typeof entry>) =>
        applyChanges(stored, 1, { since: 1, changes: [change] }, 1000)!;

    for (const older of [entry(99, "z"), entry(100, "a"), entry(100, "b")]) {
        const result = apply(older);
        expect(result.write).toEqual([]);
        expect(result.rev).toBe(1);
        // The winner is sent back although its rev is not above `since`.
        expect(result.changes).toEqual([entry(100, "b")]);
    }
    for (const newer of [entry(101, "a"), entry(100, "c")]) {
        const result = apply(newer);
        expect(result.rev).toBe(2);
        expect(result.write).toEqual([{ ...newer, rev: 2 }]);
        expect(result.changes).toEqual([newer]);
    }
});

test("times far in the future are clamped", () => {
    const apply = (at: number) =>
        applyChanges([], 0, { since: 0, changes: [entry(at)] }, 1000)!.write[0]
            .updatedAt;

    expect(apply(61_000)).toBe(61_000);
    expect(apply(61_001)).toBe(1000);
});

test("a room cannot exceed its entry limit", () => {
    const changes = Array.from({ length: MAX_ROOM_ENTRIES }, (_, i) =>
        entry(1, "a", `q:${i}`),
    );
    const full = applyChanges([], 0, { since: 0, changes }, 1000)!;
    const more = { since: 0, changes: [entry(1, "a", "area")] };

    expect(applyChanges(full.write, full.rev, more, 1000)).toBeNull();
});

test("request validation", () => {
    const valid = {
        clientId: "a",
        name: "",
        since: 0,
        changes: [entry(1), { ...entry(1, "a", "area"), blob: null }],
    };
    expect(parseSyncRequest(valid)).toEqual(valid);

    for (const bad of [
        null,
        { ...valid, clientId: "" },
        { ...valid, name: "not base64!" },
        { ...valid, since: -1 },
        { ...valid, changes: {} },
        { ...valid, changes: [{ ...entry(1), key: "other" }] },
        { ...valid, changes: [{ ...entry(1), updatedAt: 1.5 }] },
        { ...valid, changes: [{ ...entry(1), blob: 5 }] },
    ]) {
        expect(parseSyncRequest(bad)).toBeNull();
    }
});

test("allowed origins", () => {
    expect(isAllowedOrigin("https://djh961.github.io")).toBe(true);
    expect(isAllowedOrigin("http://localhost:4321")).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:8080")).toBe(true);
    expect(isAllowedOrigin("https://djh961.github.io.evil.com")).toBe(false);
    expect(isAllowedOrigin("http://localhost.evil.com")).toBe(false);
});

test("presence is throttled and expires", () => {
    expect(shouldWritePresence(undefined, 0)).toBe(true);
    expect(shouldWritePresence(0, 29_999)).toBe(false);
    expect(shouldWritePresence(0, 30_000)).toBe(true);
    const client = { clientId: "a", name: "", seenAt: 0 };
    expect(visibleClients([client], 300_000)).toHaveLength(1);
    expect(visibleClients([client], 300_001)).toHaveLength(0);
});
