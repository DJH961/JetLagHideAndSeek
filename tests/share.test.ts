import { expect, test, vi } from "vitest";

import {
    createSnapshot,
    ShareError,
    syncRoom,
} from "@/lib/share/api";
import {
    decryptJson,
    decryptResponse,
    encryptEntries,
    encryptJson,
    exportKey,
    generateKey,
    importKey,
} from "@/lib/share/crypto";

test("encrypt and decrypt with an exported key", async () => {
    const key = await generateKey();
    const value = { name: "Gare Centrale ü", list: [1, 2.5, null] };
    const text = await encryptJson(key, value);
    const imported = await importKey(await exportKey(key));

    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await decryptJson(imported, text)).toEqual(value);
    expect(await encryptJson(key, value)).not.toBe(text);
});

test("wrong key fails", async () => {
    const text = await encryptJson(await generateKey(), { a: 1 });

    await expect(decryptJson(await generateKey(), text)).rejects.toThrow();
});

test("entries survive encryption, deletions stay null", async () => {
    const key = await generateKey();
    const entries = [
        { key: "area", updatedAt: 1, clientId: "a", value: { r: 500 } },
        { key: "q:1", updatedAt: 2, clientId: "a", value: null },
    ];
    const changes = await encryptEntries(key, entries);

    expect(changes[1].blob).toBeNull();
    const response = { now: 5, rev: 2, changes, clients: [] };
    expect((await decryptResponse(key, response)).changes).toEqual(entries);
});

test("unreachable service is reported", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
    await expect(createSnapshot({})).rejects.toThrow(ShareError);
    await expect(
        syncRoom("x", { clientId: "a", name: "", since: 0, changes: [] }),
    ).rejects.toThrow(ShareError);
    vi.unstubAllGlobals();
});
