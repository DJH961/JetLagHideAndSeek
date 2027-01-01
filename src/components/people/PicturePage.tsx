/** The picture and colour of one player, which everybody may change. */
import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import { type PointerEvent, useEffect, useRef, useState } from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { Camera, Check, Images, Trash2 } from "@/components/icons";
import { Note, Problem } from "@/components/share/parts";
import { Pair } from "@/components/tabs/parts";
import { preparePhoto } from "@/lib/game/photos";
import { openPage } from "@/lib/panelPages";
import {
    type Crop,
    cropPicture,
    firstCrop,
    moveCrop,
    zoomCrop,
} from "@/lib/pictureCrop";
import { lookOf, looks, PLAYER_COLORS, setLook } from "@/lib/portraits";
import { players } from "@/lib/share/gameRoom";
import { cn } from "@/lib/utils";

import { Portrait } from "./Portrait";

/** Whose picture the page shows. */
const shownPlayer = atom("");

export const openPicture = (name: string) => {
    shownPlayer.set(name);
    openPage("share", "picture");
};

const useIsMe = (name: string) =>
    useStore(players).some((p) => p.isMe && p.name === name);

export const usePictureTitle = () => {
    const name = useStore(shownPlayer);
    return useIsMe(name) ? "Your picture" : `Picture of ${name}`;
};

/** Drag with one finger, pinch with two; the wheel does the same. */
const Frame = ({
    image,
    crop,
    onCrop,
    background,
}: {
    image: HTMLImageElement;
    crop: Crop;
    onCrop: (crop: Crop) => void;
    background: string;
}) => {
    const box = useRef<HTMLDivElement>(null);
    const fingers = useRef(new Map<number, { x: number; y: number }>());
    const size = { width: image.naturalWidth, height: image.naturalHeight };
    // Two fingers may move before the page is drawn again
    const now = useRef(crop);
    now.current = crop;
    const change = (next: Crop) => {
        now.current = next;
        onCrop(next);
    };
    const place = (event: { clientX: number; clientY: number }) => {
        const { left, top, width } = box.current!.getBoundingClientRect();
        return {
            x: (event.clientX - left) / width,
            y: (event.clientY - top) / width,
        };
    };
    const middle = () => {
        const [a, b = a] = [...fingers.current.values()];
        return {
            x: (a.x + b.x) / 2,
            y: (a.y + b.y) / 2,
            apart: Math.hypot(a.x - b.x, a.y - b.y),
        };
    };
    const move = (event: PointerEvent) => {
        if (!fingers.current.has(event.pointerId)) return;
        const before = middle();
        fingers.current.set(event.pointerId, place(event));
        const after = middle();
        let next = moveCrop(size, now.current, {
            dx: after.x - before.x,
            dy: after.y - before.y,
        });
        if (before.apart > 0.02 && after.apart > 0.02) {
            next = zoomCrop(size, next, after.apart / before.apart, after);
        }
        change(next);
    };
    const lift = (event: PointerEvent) =>
        void fingers.current.delete(event.pointerId);
    const percent = (part: number) => `${(part / crop.side) * 100}%`;
    return (
        <div
            ref={box}
            className="relative size-full cursor-move touch-none select-none overflow-hidden rounded-lg"
            style={{ background }}
            onPointerDown={(event) => {
                if (fingers.current.size > 1) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                fingers.current.set(event.pointerId, place(event));
            }}
            onPointerMove={move}
            onPointerUp={lift}
            onPointerCancel={lift}
            onWheel={(event) =>
                change(
                    zoomCrop(
                        size,
                        now.current,
                        Math.exp(-event.deltaY / 500),
                        place(event),
                    ),
                )
            }
        >
            <img
                src={image.src}
                alt="The part which is used"
                draggable={false}
                className="pointer-events-none absolute max-w-none"
                style={{
                    width: percent(size.width),
                    height: percent(size.height),
                    left: percent(-crop.x),
                    top: percent(-crop.y),
                }}
            />
        </div>
    );
};

export const PicturePage = () => {
    const name = useStore(shownPlayer);
    const all = useStore(looks);
    const isMe = useIsMe(name);
    const look = lookOf(all, name);
    const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
    const [crop, setCrop] = useState<Crop | null>(null);
    const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
    const camera = useRef<HTMLInputElement>(null);
    const album = useRef<HTMLInputElement>(null);
    const gone = useRef(false);

    useEffect(() => {
        gone.current = false;
        return () => void (gone.current = true);
    }, []);
    useEffect(
        () => () => {
            if (photo) URL.revokeObjectURL(photo.src);
        },
        [photo],
    );

    const open = async (file: File | undefined) => {
        if (!file) return;
        setState("busy");
        try {
            // Upright, not too large, and without the place it was taken
            const { blob } = await preparePhoto(file);
            const image = new Image();
            image.src = URL.createObjectURL(blob);
            await image.decode();
            if (gone.current) return URL.revokeObjectURL(image.src);
            setCrop(
                firstCrop({
                    width: image.naturalWidth,
                    height: image.naturalHeight,
                }),
            );
            setPhoto(image);
            setState("idle");
        } catch {
            if (!gone.current) setState("failed");
        }
    };
    const use = () => {
        try {
            setLook(name, { picture: cropPicture(photo!, crop!) });
            setPhoto(null);
            setCrop(null);
        } catch {
            setState("failed");
        }
    };
    const input = (
        ref: typeof camera,
        label: string,
        capture?: "user" | "environment",
    ) => (
        <input
            ref={ref}
            type="file"
            accept="image/*"
            capture={capture}
            aria-label={label}
            tabIndex={-1}
            className="hidden"
            onChange={(event) => {
                void open(event.target.files?.[0]);
                // The same one may be chosen again
                event.target.value = "";
            }}
        />
    );
    const [from, to] = PLAYER_COLORS[look.color] ?? PLAYER_COLORS.blue;
    const others = Object.keys(all).filter(
        (other) => other !== name && all[other].color === look.color,
    );
    const colour = look.color;

    if (!name) return null;
    return (
        <>
            {input(camera, "Take a photo", isMe ? "user" : "environment")}
            {input(album, "Choose a picture")}
            <div className="mx-auto mt-3 size-[216px] shrink-0 rounded-xl border-[3px] border-foreground p-[3px]">
                {photo && crop ? (
                    <Frame
                        image={photo}
                        crop={crop}
                        onCrop={setCrop}
                        background={`linear-gradient(${from}, ${to})`}
                    />
                ) : (
                    <Portrait name={name} className="size-full rounded-lg" />
                )}
            </div>
            <div className="px-4 text-center" role="status">
                <Note>
                    {state === "busy"
                        ? "Opening the picture…"
                        : photo
                          ? "Drag and pinch to fit"
                          : `Everybody in the room sees ${isMe ? "your" : "this"} picture and can change it`}
                </Note>
            </div>
            {state === "failed" && (
                <div className="px-4">
                    <Problem>
                        This picture cannot be opened. Try another one.
                    </Problem>
                </div>
            )}
            <div
                role="group"
                aria-label="Colour"
                className="mx-2 flex justify-center gap-1"
            >
                {Object.entries(PLAYER_COLORS).map(([id, [main]]) => (
                    <button
                        key={id}
                        type="button"
                        aria-pressed={id === colour}
                        className="flex min-w-0 max-w-14 flex-1 scroll-mb-16 flex-col items-center gap-1.5 rounded-md py-1.5 text-xs capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => setLook(name, { color: id })}
                    >
                        <span
                            className={cn(
                                "flex size-10 items-center justify-center rounded-[5px]",
                                id === colour &&
                                    "outline outline-[3px] outline-offset-2 outline-foreground",
                            )}
                            style={{ background: main }}
                        >
                            {id === colour && (
                                <Check
                                    aria-hidden
                                    className="size-6 text-[#14202b]"
                                    strokeWidth={3}
                                />
                            )}
                        </span>
                        {id}
                    </button>
                ))}
            </div>
            {others.length > 0 && (
                <div className="px-4 text-center">
                    <Note>Also the colour of {others.join(", ")}</Note>
                </div>
            )}
            {/* In reach also while the panel covers only half the map */}
            <Pair className="sticky bottom-0 bg-background px-2 py-2">
                {photo ? (
                    <>
                        <button
                            type="button"
                            className={actionClass}
                            disabled={state === "busy"}
                            onClick={() => album.current?.click()}
                        >
                            <Images aria-hidden className="size-5" />
                            Another
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            disabled={state === "busy"}
                            onClick={use}
                        >
                            <Check aria-hidden className="size-5" />
                            Use picture
                        </button>
                    </>
                ) : (
                    <>
                        {look.picture && (
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => setLook(name, { picture: null })}
                            >
                                <Trash2
                                    aria-hidden
                                    className="size-5 shrink-0 max-[359px]:hidden"
                                />
                                Remove
                            </button>
                        )}
                        <button
                            type="button"
                            className={actionClass}
                            disabled={state === "busy"}
                            onClick={() => camera.current?.click()}
                        >
                            <Camera
                                aria-hidden
                                className="size-5 shrink-0 max-[359px]:hidden"
                            />
                            Camera
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            disabled={state === "busy"}
                            onClick={() => album.current?.click()}
                        >
                            <Images
                                aria-hidden
                                className="size-5 shrink-0 max-[359px]:hidden"
                            />
                            Choose
                        </button>
                    </>
                )}
            </Pair>
        </>
    );
};

/** At the end of a player's row. */
export const PictureButton = ({
    name,
    isMe,
}: {
    name: string;
    isMe?: boolean;
}) => {
    const has = !!lookOf(useStore(looks), name).picture;
    if (!name) return null;
    return (
        <button
            type="button"
            aria-label={`${has ? "Change" : "Add"} the picture of ${isMe ? "yourself" : name}`}
            className={cn(
                actionClass,
                "shrink-0 text-[13px]",
                !isMe && "px-0 w-11",
            )}
            onClick={() => openPicture(name)}
        >
            <Camera aria-hidden className="size-5 shrink-0" />
            {isMe && (has ? "Picture" : "Add picture")}
        </button>
    );
};
