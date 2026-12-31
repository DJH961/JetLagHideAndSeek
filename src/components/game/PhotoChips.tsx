/** On the map: the photo questions asked, by their number. They have no pin. */
import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import {
    Ban,
    Camera,
    CameraOff,
    LoaderCircle,
    Shuffle,
} from "@/components/icons";
import { PhotoGallery } from "@/components/photo/PhotoGallery";
import { PhotoViewer } from "@/components/photo/PhotoViewer";
import { usePhoto } from "@/components/photo/Pictures";
import { panel, panelSize, showQuestion } from "@/lib/appearance";
import { asks, gameNow, replies, second } from "@/lib/game/ledger";
import {
    type Ask,
    isRevealed,
    type PhotoRef,
    type Reply,
    sentPhotos,
} from "@/lib/game/model";
import { nameOfAsk } from "@/lib/game/photoRules";
import { loadPhoto } from "@/lib/game/photos";
import { replaced } from "@/lib/game/replaced";
import { hider } from "@/lib/hider";
import { numbers } from "@/lib/numbering";
import { cn } from "@/lib/utils";

/** More than this many and the older ones go behind one "+4" chip. */
const MAX_CHIPS = 3;

const openCard = (key: number) => {
    panelSize.set("half");
    showQuestion(key, "questions");
};

interface Shown {
    key: number;
    photos: PhotoRef[];
    caption: string;
}

/** The large pictures, once loaded; the card says what went wrong. */
const Large = ({ shown, onClose }: { shown: Shown; onClose: () => void }) => {
    const [pictures, setPictures] =
        useState<{ blob: Blob; url: string; caption: string }[]>();

    useEffect(() => {
        let gone = false;
        let urls: string[] = [];
        Promise.all(shown.photos.map(loadPhoto)).then(
            (blobs) => {
                if (gone) return;
                urls = blobs.map((blob) => URL.createObjectURL(blob));
                setPictures(
                    blobs.map((blob, i) => ({
                        blob,
                        url: urls[i],
                        caption: shown.caption,
                    })),
                );
            },
            () => {
                if (gone) return;
                onClose();
                openCard(shown.key);
            },
        );
        return () => {
            gone = true;
            urls.forEach((url) => URL.revokeObjectURL(url));
        };
    }, [shown]);

    return pictures ? (
        <PhotoViewer pictures={pictures} first={0} onClose={onClose} />
    ) : (
        <span
            role="status"
            className="flex size-11 items-center justify-center"
        >
            <LoaderCircle aria-hidden className="size-5 animate-spin" />
            <span className="sr-only">Loading the photo</span>
        </span>
    );
};

/**
 * Dashed with a camera while it waits; the picture itself once there is one;
 * for one closed without a picture a dimmed sign of why.
 */
const Chip = ({
    ask,
    reply,
    number,
    onPictures,
}: {
    ask: Ask;
    /** Only what this side may know. */
    reply: Reply | undefined;
    number: number;
    onPictures: (shown: Shown) => void;
}) => {
    const photos = reply?.outcome === "answered" ? reply.photos : undefined;
    const url = usePhoto(photos?.[0]);
    const name = nameOfAsk(ask);
    const Closed =
        reply?.outcome === "veto"
            ? Ban
            : reply?.outcome === "randomize"
              ? Shuffle
              : reply?.outcome === "cannot"
                ? CameraOff
                : Camera;
    const state = !reply
        ? "waiting for answer"
        : reply.outcome === "answered"
          ? "answered"
          : reply.outcome === "randomize"
            ? "randomized"
            : "closed without a photo";

    return (
        <button
            type="button"
            aria-label={`Question ${number}, photo: ${name}, ${state}`}
            onClick={() =>
                photos?.length
                    ? onPictures({
                          key: ask.key,
                          photos,
                          caption: `Question ${number}: ${name}`,
                      })
                    : openCard(ask.key)
            }
            className="relative flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <span
                className={cn(
                    "flex size-10 flex-col items-center justify-center overflow-hidden rounded-full border-2 bg-white leading-none text-black shadow-md",
                    reply ? "border-white" : "border-dashed border-neutral-900",
                )}
            >
                {url ? (
                    <img
                        src={url}
                        alt=""
                        className="h-full w-full object-cover"
                    />
                ) : (
                    <>
                        <Closed
                            aria-hidden
                            className={cn(
                                "size-3.5",
                                reply &&
                                    reply.outcome !== "answered" &&
                                    "size-4 text-neutral-500",
                            )}
                        />
                        <span className="text-[15px] font-semibold tabular-nums">
                            {number}
                        </span>
                    </>
                )}
            </span>
            {url && (
                <span className="absolute bottom-0 right-0 flex h-5 min-w-5 items-center justify-center rounded-full border border-neutral-900 bg-white px-1 text-xs font-semibold leading-none tabular-nums text-black">
                    {number}
                </span>
            )}
        </button>
    );
};

export const PhotoChips = () => {
    const list = useStore(asks);
    const all = useStore(replies);
    const hiding = useStore(hider).enabled;
    const $numbers = useStore(numbers);
    const gone = useStore(replaced);
    useStore(second);
    const [shown, setShown] = useState<Shown | null>(null);
    const [gallery, setGallery] = useState(false);
    const now = gameNow();
    const photos = list
        // The drawn one carries the number of a randomized one now
        .filter((a) => a.type === "photo" && !gone.has(a.key))
        .map((ask) => {
            const reply = all.find((r) => r.key === ask.key);
            // Seekers learn nothing of a held back reply
            const known = hiding || isRevealed(reply, now) ? reply : undefined;
            return { ask, reply: known };
        });
    if (photos.length === 0) return null;

    // Waiting ones first and always there, then the newest
    const open = photos.filter((x) => !x.reply);
    const closed = photos.filter((x) => x.reply).reverse();
    const room = Math.max(0, MAX_CHIPS - open.length);
    const visible = [...open, ...closed.slice(0, room)];
    const more = photos.length - visible.length;
    const showMore = () => {
        if (sentPhotos(list, all, now).length > 0) return setGallery(true);
        panelSize.set("half");
        panel.set("questions");
    };

    return (
        <div
            role="group"
            aria-label="Photo questions"
            className="pointer-events-auto flex max-w-[calc(100%-3.5rem)] items-center gap-1 self-start overflow-x-auto p-0.5"
        >
            {visible.map(({ ask, reply }) => (
                <Chip
                    key={ask.key}
                    ask={ask}
                    reply={reply}
                    number={$numbers.get(ask.key) ?? 0}
                    onPictures={setShown}
                />
            ))}
            {more > 0 && (
                <button
                    type="button"
                    aria-label={`${more} more photo questions, show all photos`}
                    onClick={showMore}
                    className="flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <span className="flex size-10 items-center justify-center rounded-full border-2 border-neutral-400 bg-white text-[15px] font-semibold tabular-nums text-black shadow-md">
                        +{more}
                    </span>
                </button>
            )}
            {shown && <Large shown={shown} onClose={() => setShown(null)} />}
            {gallery && <PhotoGallery onClose={() => setGallery(false)} />}
        </div>
    );
};
