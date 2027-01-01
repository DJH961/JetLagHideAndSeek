/**
 * Every photo of this round in one place: those the hiders sent, those of the
 * curses, and folded away the cards.
 */
import { useStore } from "@nanostores/react";
import { useEffect, useRef, useState } from "react";

import { Disc } from "@/components/cards/Disc";
import { BUTTON } from "@/components/cards/shared";
import { ChevronDown, Images, RotateCw, X } from "@/components/icons";
import { cursePhotos } from "@/lib/game/curseSpecs";
import { asks, curses, gameNow, replies, second } from "@/lib/game/ledger";
import { isRevealed, type PhotoRef, sentPhotos } from "@/lib/game/model";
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
    /** Of the question; none for a curse or a card. */
    number?: number;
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
    const named =
        number === undefined ? caption : `question ${number}, ${caption}`;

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
            {number !== undefined && (
                <span className="pointer-events-none absolute left-1 top-1">
                    <Disc number={number} kind="photo" />
                </span>
            )}
            <button
                type="button"
                aria-label={
                    failed
                        ? `Load again: ${named}`
                        : `${named} ${part}, show large`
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

/** Only what the seekers may see by now. */
const useAll = () => {
    const now = Math.max(useStore(second), gameNow());
    const $numbers = useStore(numbers);
    const list = useStore(asks);
    const all = useStore(replies);
    const cursed = cursePhotos(useStore(curses).filter((c) => c.at <= now));
    const sent = sentPhotos(list, all, now);

    const inParts = <T extends { photo: PhotoRef }>(
        items: T[],
        groupOf: (item: T) => unknown,
    ) =>
        items.map((item) => {
            const same = items.filter((x) => groupOf(x) === groupOf(item));
            return same.length > 1
                ? `${same.indexOf(item) + 1} of ${same.length}`
                : "";
        });
    const parts = inParts(sent, (x) => x.ask.key);
    const cards = all.flatMap((r) =>
        r.proof && isRevealed(r, now)
            ? [
                  {
                      photo: r.proof,
                      name: r.outcome === "randomize" ? "Randomize" : "Veto",
                      at: r.revealAt,
                  },
              ]
            : [],
    );
    const plain = ({ photo, name, at }: (typeof cards)[number]) => ({
        photo,
        at,
        caption: name,
        part: "",
        number: undefined as number | undefined,
    });
    return {
        photos: [
            ...sent.map(({ photo, ask, at }, i) => ({
                photo,
                at,
                caption: nameOfAsk(ask),
                part: parts[i],
                number: $numbers.get(ask.key) as number | undefined,
            })),
            ...cursed.pictures.map(plain),
        ].sort((a, b) => b.at - a.at),
        cards: [...cursed.cards, ...cards]
            .sort((a, b) => b.at - a.at)
            .map(plain),
    };
};

// One large, then two side by side, three across once there are many
const columnsFor = (count: number) =>
    count === 1
        ? "mx-auto max-w-sm grid-cols-1"
        : count === 2
          ? "mx-auto max-w-2xl grid-cols-2"
          : count < 9
            ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
            : "grid-cols-2 min-[360px]:grid-cols-3 sm:grid-cols-4 lg:grid-cols-6";

export const PhotoGallery = ({ onClose }: { onClose: () => void }) => {
    const { photos, cards } = useAll();
    // Nothing else to see: then they are not hidden away
    const [withCards, setWithCards] = useState(photos.length === 0);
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

    const open = (list: typeof photos, id: string) => {
        const ready = list
            .filter(({ photo }) => blobs[photo.id])
            .map(({ photo, number, caption }) => ({
                id: photo.id,
                blob: blobs[photo.id],
                url: URL.createObjectURL(blobs[photo.id]),
                caption:
                    number === undefined
                        ? caption
                        : `Question ${number}: ${caption}`,
            }));
        setFirst(ready.findIndex((x) => x.id === id));
        setShown(ready);
    };
    const grid = (list: typeof photos, columns: string) => (
        <ul className={cn("grid gap-2 p-3", columns)}>
            {list.map(({ photo, at, caption, part, number }) => (
                <Tile
                    key={photo.id}
                    photo={photo}
                    number={number}
                    caption={caption}
                    part={part}
                    time={clockTime(at)}
                    onLoaded={(id, blob) =>
                        setBlobs((old) => ({ ...old, [id]: blob }))
                    }
                    onOpen={() => open(list, photo.id)}
                />
            ))}
        </ul>
    );

    return (
        <>
            <dialog
                ref={dialog}
                aria-label="All photos"
                onCancel={(event) => {
                    event.preventDefault();
                    onClose();
                }}
                className="pointer-events-auto m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto bg-background p-0 pb-[env(safe-area-inset-bottom)] text-foreground"
            >
                <div className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
                    <h2 className="min-w-0 flex-1 font-show text-[15px] leading-tight">
                        All photos ({photos.length})
                    </h2>
                    <button type="button" className={BUTTON} onClick={onClose}>
                        <X aria-hidden className="size-4" />
                        Close
                    </button>
                </div>
                {photos.length > 0 && grid(photos, columnsFor(photos.length))}
                {cards.length > 0 && (
                    <section className="border-t border-border">
                        <button
                            type="button"
                            aria-expanded={withCards}
                            className="flex min-h-12 w-full items-center gap-2 px-3 text-left text-[17px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            onClick={() => setWithCards(!withCards)}
                        >
                            <span className="flex-1">
                                Cards ({cards.length})
                            </span>
                            <ChevronDown
                                aria-hidden
                                className={cn(
                                    "size-5",
                                    withCards && "rotate-180",
                                )}
                            />
                        </button>
                        {withCards &&
                            grid(
                                cards,
                                "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6",
                            )}
                    </section>
                )}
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

/** Opens the gallery; there once the first photo has arrived. */
export const PhotoGalleryButton = () => {
    const { photos, cards } = useAll();
    const [open, setOpen] = useState(false);
    const count = photos.length + cards.length;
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
