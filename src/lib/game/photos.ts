/**
 * Pictures of photo questions. Every picture is drawn anew and saved as JPEG
 * before it goes anywhere: the original file carries the place it was taken.
 * The chosen pictures of an open question are kept on this phone until sent, and
 * without a room, where nothing is sent, those of an answer too.
 */
import { atom } from "nanostores";

import { createSnapshot, loadSnapshot } from "@/lib/share/api";
import { fromBase64Url, toBase64Url } from "@/lib/share/crypto";

import type { PhotoRef } from "./model";

export const MAX_SIDE = 1600;
/** As base64 inside the encrypted upload this stays below the server's 1 MiB. */
export const MAX_BYTES = 650_000;
export const MAX_PHOTOS = 3;

const SIDES = [MAX_SIDE, 1280, 1024, 800, 640];
/** A smaller picture looks better than a badly compressed one. */
const QUALITIES = [0.85, 0.75, 0.65];
/** Only when even the smallest size is still too large. */
const LAST_QUALITIES = [0.55, 0.45];
/** iPhones draw no larger canvas than about this. */
const MAX_AREA = 16_000_000;
const KEEP_MS = 30 * 24 * 60 * 60_000;

export interface Picture {
    blob: Blob;
    width: number;
    height: number;
}

export const fitSize = (width: number, height: number, side = MAX_SIDE) => {
    const factor = Math.min(1, side / Math.max(width, height));
    return {
        width: Math.max(1, Math.round(width * factor)),
        height: Math.max(1, Math.round(height * factor)),
    };
};

/**
 * The sizes to draw one after the other: halved until the target is less than
 * half away, because one big step gives jagged edges.
 */
export const halvingSteps = (
    from: { width: number; height: number },
    to: { width: number; height: number },
) => {
    const steps: { width: number; height: number }[] = [];
    let { width, height } = from;
    while (width > 2 * to.width && height > 2 * to.height) {
        width = Math.round(width / 2);
        height = Math.round(height / 2);
        if (width * height <= MAX_AREA) steps.push({ width, height });
    }
    return [...steps, { width: to.width, height: to.height }];
};

/** The picture at one size, ready to be saved at several qualities. */
export interface Scaled {
    encode: (quality: number) => Promise<Blob>;
    close: () => void;
}

/** Lowers the quality a little, then the size, until it is small enough. */
export const shrinkToLimit = async (
    width: number,
    height: number,
    scale: (width: number, height: number) => Scaled,
    limit = MAX_BYTES,
): Promise<Picture> => {
    // A small picture has fewer sizes to try, and is never enlarged
    const sizes = SIDES.map((side) => fitSize(width, height, side)).filter(
        (size, i, all) => size.width !== all[i - 1]?.width,
    );
    for (const [i, size] of sizes.entries()) {
        const scaled = scale(size.width, size.height);
        try {
            const last = i === sizes.length - 1 ? LAST_QUALITIES : [];
            for (const quality of [...QUALITIES, ...last]) {
                const blob = await scaled.encode(quality);
                if (blob.size <= limit) return { blob, ...size };
            }
        } finally {
            scaled.close();
        }
    }
    throw new Error("This picture cannot be made small enough");
};

/** Frees the memory at once, which phones are short of. */
const free = (canvas: HTMLCanvasElement) => {
    canvas.width = 0;
    canvas.height = 0;
};

const draw = (source: CanvasImageSource, width: number, height: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
        free(canvas);
        throw new Error("Not enough memory for this picture");
    }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    // JPEG has no transparency
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(source, 0, 0, width, height);
    return canvas;
};

const scaleImage = (
    image: ImageBitmap | HTMLImageElement,
    width: number,
    height: number,
): Scaled => {
    let canvas: HTMLCanvasElement | undefined;
    for (const step of halvingSteps(image, { width, height })) {
        const previous = canvas;
        try {
            canvas = draw(previous ?? image, step.width, step.height);
        } finally {
            if (previous) free(previous);
        }
    }
    const done = canvas!;
    return {
        encode: (quality) =>
            new Promise((resolve, reject) =>
                done.toBlob(
                    (blob) =>
                        blob
                            ? resolve(blob)
                            : reject(new Error("Could not save the picture")),
                    "image/jpeg",
                    quality,
                ),
            ),
        close: () => free(done),
    };
};

/** The picture the right way up, as the camera meant it. */
const decode = async (file: Blob) => {
    try {
        const image = await createImageBitmap(file, {
            imageOrientation: "from-image",
        });
        return { image, close: () => image.close() };
    } catch {
        const url = URL.createObjectURL(file);
        const image = new Image();
        const close = () => {
            URL.revokeObjectURL(url);
            image.src = "";
        };
        try {
            image.src = url;
            await image.decode();
        } catch (error) {
            close();
            throw error;
        }
        return { image, close };
    }
};

/** Always drawn anew, so that nothing of the original file is left. */
export const preparePhoto = async (file: Blob) => {
    const { image, close } = await decode(file);
    try {
        return await shrinkToLimit(image.width, image.height, (width, height) =>
            scaleImage(image, width, height),
        );
    } finally {
        close();
    }
};

/* Kept on the phone */

let database: Promise<IDBDatabase> | undefined;

const open = () =>
    (database ??= new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("jlhs-photos", 1);
        request.onupgradeneeded = () =>
            request.result.createObjectStore("items");
        request.onsuccess = () => {
            prune(request.result);
            resolve(request.result);
        };
        request.onerror = () => reject(request.error);
    }));

/** The server forgets after 30 days, and so does the phone. */
const prune = (db: IDBDatabase) => {
    const walk = db
        .transaction("items", "readwrite")
        .objectStore("items")
        .openCursor();
    walk.onsuccess = () => {
        const cursor = walk.result;
        if (!cursor) return;
        if (Date.now() - cursor.value.at > KEEP_MS) cursor.delete();
        cursor.continue();
    };
};

/** Undefined where the phone cannot store; pictures then live in memory. */
const stored = async <T>(
    mode: IDBTransactionMode,
    act: (store: IDBObjectStore) => IDBRequest,
): Promise<T | undefined> => {
    try {
        if (typeof indexedDB === "undefined") return undefined;
        const db = await open();
        return await new Promise<T>((resolve, reject) => {
            const tx = db.transaction("items", mode);
            const request = act(tx.objectStore("items"));
            tx.oncomplete = () => resolve(request.result as T);
            tx.onerror = tx.onabort = () => reject(tx.error);
        });
    } catch {
        return undefined;
    }
};

const read = async <T>(key: string) =>
    (await stored<{ value: T }>("readonly", (s) => s.get(key)))?.value;
const save = (key: string, value: unknown) =>
    stored("readwrite", (s) => s.put({ value, at: Date.now() }, key));
const remove = (key: string) => stored("readwrite", (s) => s.delete(key));

/* Server */

const loaded = new Map<string, Promise<Blob>>();

/** Its picture is only on the phone which took it. */
export const isOwnPhoto = ({ key }: Pick<PhotoRef, "key">) => key === "";

const keepPhoto = async ({
    blob,
    width,
    height,
}: Picture): Promise<PhotoRef> => {
    const id = `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    loaded.set(id, Promise.resolve(blob));
    await save(`photo:${id}`, blob);
    return { id, key: "", width, height };
};

let inRoom = () => true;
/** Set by `ownPhotos.ts`, which knows of the room. */
export const uploadsIf = (sends: () => boolean) => {
    inRoom = sends;
};

/** To the others in the room; without one it stays on this phone. */
export const uploadPhoto = async (picture: Picture): Promise<PhotoRef> => {
    if (!inRoom()) return keepPhoto(picture);
    const { blob, width, height } = picture;
    const jpeg = toBase64Url(new Uint8Array(await blob.arrayBuffer()));
    const { id, key } = await createSnapshot({ jpeg });
    loaded.set(id, Promise.resolve(blob));
    void save(`photo:${id}`, blob);
    return { id, key, width, height };
};

const fetchPhoto = async ({ id, key }: PhotoRef) => {
    const kept = await read<Blob>(`photo:${id}`);
    if (kept) return kept;
    if (isOwnPhoto({ key })) throw new Error("Not on this phone");
    const { jpeg } = await loadSnapshot<{ jpeg: string }>(id, key);
    const blob = new Blob([fromBase64Url(jpeg)], { type: "image/jpeg" });
    void save(`photo:${id}`, blob);
    return blob;
};

/** From memory or the phone when seen before, so without network. */
export const loadPhoto = (ref: PhotoRef) => {
    let found = loaded.get(ref.id);
    if (!found) {
        found = fetchPhoto(ref);
        loaded.set(ref.id, found);
        found.catch(() => loaded.delete(ref.id));
    }
    return found;
};

export const photoFile = (blob: Blob, index: number) =>
    new File([blob], `photo-${index + 1}.jpg`, { type: "image/jpeg" });

/* Chosen, not yet sent */

export interface Draft extends Picture {
    id: string;
    status: "uploading" | "failed" | "ready";
    failures: number;
    ref?: PhotoRef;
}

/** By the key of the question. */
export const drafts = atom<Record<number, Draft[]>>({});
/** How many pictures of a question are being made smaller. */
export const preparing = atom<Record<number, number>>({});

/** All pictures on this phone. Those of a running game load again. */
export const forgetPhotos = async () => {
    loaded.clear();
    drafts.set({});
    await stored("readwrite", (s) => s.clear());
};

const draftsOf = (askKey: number) => drafts.get()[askKey] ?? [];

const setDrafts = (askKey: number, list: Draft[]) => {
    drafts.set({ ...drafts.get(), [askKey]: list });
    void (list.length
        ? save(`draft:${askKey}`, list)
        : remove(`draft:${askKey}`));
};

const patch = (askKey: number, id: string, changes: Partial<Draft>) =>
    setDrafts(
        askKey,
        draftsOf(askKey).map((d) => (d.id === id ? { ...d, ...changes } : d)),
    );

const sending = new Set<string>();

const upload = async (askKey: number, id: string) => {
    const draft = draftsOf(askKey).find((d) => d.id === id);
    if (!draft || draft.ref || sending.has(id)) return;
    sending.add(id);
    patch(askKey, id, { status: "uploading" });
    try {
        const ref = await uploadPhoto(draft);
        patch(askKey, id, { status: "ready", ref });
    } catch {
        const failures = draft.failures + 1;
        patch(askKey, id, { status: "failed", failures });
        // Tries again by itself a few times, then on tap or once online
        if (failures < 5) {
            setTimeout(() => void upload(askKey, id), failures * 5000);
        }
    } finally {
        sending.delete(id);
    }
};

export const retryUploads = (askKey?: number) => {
    for (const [key, list] of Object.entries(drafts.get())) {
        if (askKey !== undefined && Number(key) !== askKey) continue;
        for (const draft of list) void upload(Number(key), draft.id);
    }
};

if (typeof window !== "undefined") {
    window.addEventListener("online", () => retryUploads());
}

const count = (askKey: number, change: number) =>
    preparing.set({
        ...preparing.get(),
        [askKey]: (preparing.get()[askKey] ?? 0) + change,
    });

export const addDraft = (
    askKey: number,
    picture: Picture,
    most = MAX_PHOTOS,
) => {
    if (draftsOf(askKey).length >= most) return;
    const id = Math.random().toString(36).slice(2);
    setDrafts(askKey, [
        ...draftsOf(askKey),
        { ...picture, id, status: "uploading", failures: 0 },
    ]);
    return upload(askKey, id);
};

/** Large pictures take much memory, so one is prepared at a time. */
let turn: Promise<unknown> = Promise.resolve();

/** Goes on when the panel is closed meanwhile. Throws if unreadable. */
export const addPhoto = async (askKey: number, file: Blob, most?: number) => {
    count(askKey, 1);
    try {
        const prepared = turn.then(() => preparePhoto(file));
        turn = prepared.catch(() => {});
        void addDraft(askKey, await prepared, most);
    } finally {
        count(askKey, -1);
    }
};

export const removeDraft = (askKey: number, id: string) =>
    setDrafts(
        askKey,
        draftsOf(askKey).filter((d) => d.id !== id),
    );

export const clearDrafts = (askKey: number) => setDrafts(askKey, []);

/** After a reload: what was chosen before, and sends what was not sent. */
export const restoreDrafts = async (askKey: number, sends = true) => {
    if (drafts.get()[askKey]) return;
    const kept = await read<Draft[]>(`draft:${askKey}`);
    if (!kept || drafts.get()[askKey]) return;
    drafts.set({ ...drafts.get(), [askKey]: kept });
    if (sends) retryUploads(askKey);
};
