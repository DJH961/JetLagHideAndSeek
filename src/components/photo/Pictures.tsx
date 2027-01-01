import { useEffect, useState } from "react";

import { actionClass } from "@/components/hider/styles";
import { RotateCw } from "@/components/icons";
import type { PhotoRef } from "@/lib/game/model";
import { isOwnPhoto, loadPhoto } from "@/lib/game/photos";

import { PhotoViewer } from "./PhotoViewer";

export const useObjectUrl = (blob: Blob | undefined) => {
    const [url, setUrl] = useState<string>();
    useEffect(() => {
        if (!blob) return setUrl(undefined);
        const made = URL.createObjectURL(blob);
        setUrl(made);
        return () => URL.revokeObjectURL(made);
    }, [blob]);
    return url;
};

/** One picture as an address, loaded in the background; none until then. */
export const usePhoto = (photo: PhotoRef | undefined) => {
    const [blob, setBlob] = useState<Blob>();
    useEffect(() => {
        let gone = false;
        setBlob(undefined);
        if (!photo) return;
        loadPhoto(photo).then(
            (loaded) => !gone && setBlob(loaded),
            () => {},
        );
        return () => {
            gone = true;
        };
    }, [photo?.id]);
    return useObjectUrl(blob);
};

type Loaded = { blob: Blob; url: string };

/** The pictures of an answer; tap one to see it large. */
export const Pictures = ({
    photos,
    small,
    tile,
}: {
    photos: PhotoRef[];
    /** Thumbnails. */
    small?: boolean;
    /** One in a row of several. */
    tile?: boolean;
}) => {
    const [pictures, setPictures] = useState<Loaded[]>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [shown, setShown] = useState<number | null>(null);
    const ids = photos.map((p) => p.id).join();

    useEffect(() => {
        let gone = false;
        let made: Loaded[] = [];
        setFailed(false);
        setPictures(undefined);
        const load = () =>
            Promise.all(photos.map(loadPhoto)).then(
                (blobs) => {
                    if (gone) return;
                    made = blobs.map((blob) => ({
                        blob,
                        url: URL.createObjectURL(blob),
                    }));
                    setPictures(made);
                },
                () => !gone && setFailed(true),
            );
        void load();
        const online = () => setAttempt((n) => n + 1);
        window.addEventListener("online", online, { once: true });
        return () => {
            gone = true;
            window.removeEventListener("online", online);
            made.forEach((p) => URL.revokeObjectURL(p.url));
        };
    }, [ids, attempt]);

    if (failed) {
        return (
            <div role="alert" className="flex items-center gap-2">
                <p className={small ? "sr-only" : "min-w-0 flex-1 text-[15px]"}>
                    {photos.some(isOwnPhoto)
                        ? "This photo is not on this phone."
                        : "Could not load the photo. Check the connection."}
                </p>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => setAttempt((n) => n + 1)}
                >
                    <RotateCw aria-hidden className="size-4" />
                    <span className={small ? "sr-only" : undefined}>Retry</span>
                </button>
            </div>
        );
    }
    if (!pictures) {
        return (
            <p role="status" className={small ? "text-xs" : "text-[15px]"}>
                {small ? "Loading…" : "Loading the photo…"}
            </p>
        );
    }
    return (
        <div className="flex gap-2">
            {pictures.map((picture, i) => (
                <button
                    key={picture.url}
                    type="button"
                    aria-label={`Show photo ${i + 1} of ${pictures.length} large`}
                    onClick={() => setShown(i)}
                    className="min-w-0 flex-1 overflow-hidden rounded-md border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <img
                        src={picture.url}
                        alt=""
                        className={
                            small
                                ? "h-14 w-full object-cover"
                                : tile
                                  ? "h-24 w-full object-cover"
                                  : "max-h-48 min-h-11 w-full object-contain"
                        }
                    />
                </button>
            ))}
            {shown !== null && (
                <PhotoViewer
                    pictures={pictures}
                    first={shown}
                    onClose={() => setShown(null)}
                />
            )}
        </div>
    );
};
