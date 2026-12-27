/** Every photo the hiders sent this round, in one place for the seekers. */
import { useStore } from "@nanostores/react";
import { Images, RotateCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Disc } from "@/components/cards/Disc";
import { BUTTON } from "@/components/cards/shared";
import { asks, gameNow, replies, second } from "@/lib/game/ledger";
import { type PhotoRef, sentPhotos } from "@/lib/game/model";
import { nameOfAsk } from "@/lib/game/photoRules";
import { loadPhoto } from "@/lib/game/photos";
import { numbers } from "@/lib/numbering";
import { cn } from "@/lib/utils";

import { PhotoViewer } from "./PhotoViewer";
import { useObjectUrl } from "./Pictures";
import { clockTime } from "./util";

const Tile = ({
    photo,
    number,
    caption,
    part,
    time,
    onLoaded,
    onOpen,
}: {
    photo: PhotoRef;
    number: number;
    caption: string;
    /** "1 of 2" for a question with several pictures. */
    part: string;
    time: string;
    onLoaded: (id: string, blob: Blob) => void;
    onOpen: () => void;
}) => {
    const [blob, setBlob] = useState<Blob>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const url = useObjectUrl(blob);

    useEffect(() => {
        let gone = false;
        setFailed(false);
        loadPhoto(photo).then(
            (loaded) => {
                if (gone) return;
                setBlob(loaded);
                onLoaded(photo.id, loaded);
            },
            () => !gone && setFailed(true),
        );
        const online = () => setAttempt((n) => n + 1);
        window.addEventListener("online", online, { once: true });
        return () => {
            gone = true;
            window.removeEventListener("online", online);
        };
    }, [photo.id, attempt]);

    return (
        <li className="relative min-w-0">
            <span className="pointer-events-none absolute left-1 top-1">
                <Disc number={number} />
            </span>
            <button
                type="button"
                aria-label={
                    failed
                        ? `Load again: question ${number}, ${caption}`
                        : `Question ${number}, ${caption} ${part}, show large`
                }
                disabled={!url && !failed}
                onClick={failed ? () => setAttempt((n) => n + 1) : onOpen}
                className="flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-md border border-border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                {url ? (
                    <img
                        src={url}
                        alt=""
                        className="h-full w-full object-cover"
                    />
                ) : failed ? (
                    <span className="flex flex-col items-center gap-1 p-2 text-[13px]">
                        <RotateCw aria-hidden className="size-5" />
                        Could not load. Tap to retry.
                    </span>
                ) : (
                    <span role="status" className="text-[13px]">
                        Loading…
                    </span>
                )}
            </button>
            <p className="break-words pt-1 text-[13px] font-semibold leading-tight">
                {caption}
            </p>
            <p className="text-xs text-muted-foreground">
                {[time, part].filter(Boolean).join(", ")}
            </p>
        </li>
    );
};

export const PhotoGallery = ({ onClose }: { onClose: () => void }) => {
    const sent = useSent();
    const $numbers = useStore(numbers);
    const captionOf = (ask: (typeof sent)[number]["ask"]) =>
        `Question ${$numbers.get(ask.key)}: ${nameOfAsk(ask)}`;
    const partOf = ({ photo, ask }: (typeof sent)[number]) => {
        const same = sent.filter((x) => x.ask.key === ask.key);
        const at = same.findIndex((x) => x.photo.id === photo.id);
        return same.length > 1 ? `${at + 1} of ${same.length}` : "";
    };
    // One large, then two side by side, three across once there are many
    const columns =
        sent.length === 1
            ? "mx-auto max-w-sm grid-cols-1"
            : sent.length === 2
              ? "mx-auto max-w-2xl grid-cols-2"
              : sent.length < 9
                ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
                : "grid-cols-2 min-[360px]:grid-cols-3 sm:grid-cols-4 lg:grid-cols-6";
    const dialog = useRef<HTMLDialogElement>(null);
    const [blobs, setBlobs] = useState<Record<string, Blob>>({});
    const [shown, setShown] = useState<
        { id: string; blob: Blob; url: string; caption: string }[] | null
    >(null);
    const [first, setFirst] = useState(0);

    useEffect(() => {
        const element = dialog.current!;
        element.showModal();
        return () => element.close();
    }, []);
    useEffect(
        () => () => shown?.forEach((x) => URL.revokeObjectURL(x.url)),
        [shown],
    );

    const open = (id: string) => {
        const ready = sent
            .filter(({ photo }) => blobs[photo.id])
            .map(({ photo, ask }) => ({
                id: photo.id,
                blob: blobs[photo.id],
                url: URL.createObjectURL(blobs[photo.id]),
                caption: captionOf(ask),
            }));
        setFirst(ready.findIndex((x) => x.id === id));
        setShown(ready);
    };

    return (
        <>
            <dialog
                ref={dialog}
                aria-label="All photos"
                onCancel={(event) => {
                    event.preventDefault();
                    onClose();
                }}
                className="pointer-events-auto m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto bg-background p-0 text-foreground"
            >
                <div className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
                    <h2 className="min-w-0 flex-1 text-[17px] font-semibold">
                        All photos ({sent.length})
                    </h2>
                    <button type="button" className={BUTTON} onClick={onClose}>
                        <X aria-hidden className="size-4" />
                        Close
                    </button>
                </div>
                <ul
                    className={cn(
                        "grid gap-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
                        columns,
                    )}
                >
                    {sent.map((item) => {
                        const { photo, ask, at } = item;
                        return (
                            <Tile
                                key={photo.id}
                                photo={photo}
                                number={$numbers.get(ask.key) ?? 0}
                                caption={nameOfAsk(ask)}
                                part={partOf(item)}
                                time={clockTime(at)}
                                onLoaded={(id, blob) =>
                                    setBlobs((old) => ({ ...old, [id]: blob }))
                                }
                                onOpen={() => open(photo.id)}
                            />
                        );
                    })}
                </ul>
            </dialog>
            {shown && (
                <PhotoViewer
                    pictures={shown}
                    first={first}
                    onClose={() => setShown(null)}
                />
            )}
        </>
    );
};

/** Only what the seekers may see by now. */
const useSent = () => {
    const now = useStore(second);
    return sentPhotos(
        useStore(asks),
        useStore(replies),
        Math.max(now, gameNow()),
    );
};

/** Opens the gallery; there once the first photo has arrived. */
export const PhotoGalleryButton = () => {
    const count = useSent().length;
    const [open, setOpen] = useState(false);
    if (count === 0) return null;
    return (
        <>
            <button
                type="button"
                className={`${BUTTON} shrink-0 flex-col gap-0.5 px-2 text-[13px]`}
                onClick={() => setOpen(true)}
            >
                <Images aria-hidden className="size-4" />
                Photos ({count})
            </button>
            {open && <PhotoGallery onClose={() => setOpen(false)} />}
        </>
    );
};
