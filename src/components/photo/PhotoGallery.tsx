/** Every photo the hiders sent this round, in one place for the seekers. */
import { useStore } from "@nanostores/react";
import { Images, RotateCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { BUTTON } from "@/components/cards/shared";
import { asks, gameNow, replies, second } from "@/lib/game/ledger";
import { type PhotoRef, sentPhotos } from "@/lib/game/model";
import { ruleOfSubject } from "@/lib/game/photoRules";
import { loadPhoto } from "@/lib/game/photos";

import { PhotoViewer } from "./PhotoViewer";
import { useObjectUrl } from "./Pictures";
import { clockTime } from "./util";

const Tile = ({
    photo,
    caption,
    time,
    onLoaded,
    onOpen,
}: {
    photo: PhotoRef;
    caption: string;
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
        <li className="min-w-0">
            <button
                type="button"
                aria-label={
                    failed ? `Load again: ${caption}` : `${caption}, show large`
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
            <p className="text-xs text-muted-foreground">{time}</p>
        </li>
    );
};

const Gallery = ({ onClose }: { onClose: () => void }) => {
    const sent = useSent();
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
                caption: nameOf(ask),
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
                <ul className="grid grid-cols-2 gap-3 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:grid-cols-3 lg:grid-cols-5">
                    {sent.map(({ photo, ask, at }) => (
                        <Tile
                            key={photo.id}
                            photo={photo}
                            caption={nameOf(ask)}
                            time={clockTime(at)}
                            onLoaded={(id, blob) =>
                                setBlobs((old) => ({ ...old, [id]: blob }))
                            }
                            onOpen={() => open(photo.id)}
                        />
                    ))}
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

const nameOf = (ask: { subject: string; label: string }) =>
    ruleOfSubject(ask.subject)?.name ?? ask.label;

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
        <div className="px-2 pb-1">
            <button
                type="button"
                className={`${BUTTON} w-full`}
                onClick={() => setOpen(true)}
            >
                <Images aria-hidden className="size-4" />
                All photos ({count})
            </button>
            {open && <Gallery onClose={() => setOpen(false)} />}
        </div>
    );
};
