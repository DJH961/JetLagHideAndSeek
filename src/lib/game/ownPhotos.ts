/**
 * Pictures taken without a room are only on the phone which took them. When a
 * room starts, that phone uploads them and puts the new reference into the
 * records, so that the others can see them too.
 */
import { room } from "@/lib/share/roomSession";

import { records, writeRecords } from "./ledger";
import type { PhotoRef } from "./model";
import { isOwnPhoto, loadPhoto, uploadPhoto, uploadsIf } from "./photos";

uploadsIf(() => !!room.get());

const isOwn = (x: unknown): x is PhotoRef =>
    typeof (x as PhotoRef)?.id === "string" &&
    (x as PhotoRef).id.startsWith("own-") &&
    isOwnPhoto(x as PhotoRef);

/** The value with every such reference put through `change`. */
const mapOwn = (
    value: unknown,
    change: (photo: PhotoRef) => PhotoRef,
): unknown => {
    if (!value || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map((x) => mapOwn(x, change));
    if (isOwn(value)) return { ...value, ...change(value) };
    return Object.fromEntries(
        Object.entries(value).map(([k, x]) => [k, mapOwn(x, change)]),
    );
};

/** Not here, or no connection; tried again once online. */
const failed = new Set<string>();
let busy = false;

export const shareOwnPhotos = async () => {
    if (busy || !room.get()) return;
    busy = true;
    try {
        for (const [name, value] of Object.entries(records.get())) {
            const found: PhotoRef[] = [];
            mapOwn(value, (photo) => {
                if (!failed.has(photo.id)) found.push(photo);
                return photo;
            });
            for (const old of found) {
                try {
                    const { width, height } = old;
                    const blob = await loadPhoto(old);
                    const next = await uploadPhoto({ blob, width, height });
                    const now = records.get()[name];
                    // Left the room, or the record is gone meanwhile
                    if (!now || isOwnPhoto(next)) continue;
                    writeRecords({
                        [name]: mapOwn(now, (photo) =>
                            photo.id === old.id ? next : photo,
                        ),
                    });
                } catch {
                    failed.add(old.id);
                }
            }
        }
    } finally {
        busy = false;
    }
};

export const startOwnPhotos = () => {
    const run = () => void shareOwnPhotos();
    const online = () => {
        failed.clear();
        run();
    };
    const stops = [records.listen(run), room.listen(run)];
    window.addEventListener("online", online);
    run();
    return () => {
        stops.forEach((stop) => stop());
        window.removeEventListener("online", online);
    };
};
