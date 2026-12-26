import { compress, decompress } from "@/lib/utils";

import type { PlainEntry, PlainResponse } from "./room";
import type { RoomEntry, SyncResponse } from "./types";

const IV_BYTES = 12;

export function toBase64Url(bytes: Uint8Array): string {
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary)
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=/g, "");
}

export function fromBase64Url(text: string) {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

export const generateKey = (): Promise<CryptoKey> =>
    crypto.subtle.generateKey({ name: "AES-GCM", length: 128 }, true, [
        "encrypt",
        "decrypt",
    ]);

export const exportKey = async (key: CryptoKey): Promise<string> =>
    toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", key)));

export async function importKey(text: string): Promise<CryptoKey> {
    const bytes = fromBase64Url(text);
    if (bytes.length !== 16) throw new Error("Invalid share key");
    return crypto.subtle.importKey("raw", bytes, "AES-GCM", true, [
        "encrypt",
        "decrypt",
    ]);
}

/** Deflates and encrypts `value`; the result is base64url of IV + ciphertext. */
export async function encryptJson(
    key: CryptoKey,
    value: unknown,
): Promise<string> {
    const plain = fromBase64Url(await compress(JSON.stringify(value)));
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const cipher = new Uint8Array(
        await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain),
    );
    const result = new Uint8Array(IV_BYTES + cipher.length);
    result.set(iv);
    result.set(cipher, IV_BYTES);
    return toBase64Url(result);
}

/** Throws if the key is wrong or the data was modified. */
export async function decryptJson<T = unknown>(
    key: CryptoKey,
    text: string,
): Promise<T> {
    const bytes = fromBase64Url(text);
    const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.subarray(0, IV_BYTES) },
        key,
        bytes.subarray(IV_BYTES),
    );
    return JSON.parse(
        await decompress(toBase64Url(new Uint8Array(plain))),
    ) as T;
}

/** Turns the output of `outgoingChanges` into `SyncRequest.changes`. */
export const encryptEntries = (
    key: CryptoKey,
    entries: PlainEntry[],
): Promise<RoomEntry[]> =>
    Promise.all(
        entries.map(async ({ value, ...entry }) => ({
            ...entry,
            blob: value === null ? null : await encryptJson(key, value),
        })),
    );

/** Turns a `SyncResponse` into the input of `applyResponse`. */
export const decryptResponse = async (
    key: CryptoKey,
    response: SyncResponse,
): Promise<PlainResponse> => ({
    now: response.now,
    rev: response.rev,
    changes: await Promise.all(
        response.changes.map(async ({ blob, ...entry }) => ({
            ...entry,
            value: blob === null ? null : await decryptJson(key, blob),
        })),
    ),
});
