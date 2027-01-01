import { useEffect, useRef, useState } from "react";

import { actionClass } from "@/components/hider/styles";
import {
    ChevronLeft,
    ChevronRight,
    Download,
    X,
    ZoomIn,
} from "@/components/icons";
import { photoFile } from "@/lib/game/photos";

import { savePicture } from "./send";
import { START, type View, zoomAt } from "./zoom";

/** One picture over the whole screen, with pinch to zoom and drag to move. */
export const PhotoViewer = ({
    pictures,
    first,
    onClose,
}: {
    pictures: { blob: Blob; url: string; caption?: string }[];
    first: number;
    onClose: () => void;
}) => {
    const dialog = useRef<HTMLDialogElement>(null);
    const stage = useRef<HTMLDivElement>(null);
    const fingers = useRef(new Map<number, { x: number; y: number }>());
    const [index, setIndex] = useState(first);
    const [view, setView] = useState<View>(START);
    const picture = pictures[index] ?? pictures[0];

    useEffect(() => {
        const element = dialog.current!;
        element.showModal();
        return () => element.close();
    }, []);

    /** A point of the screen, measured from the middle of the stage. */
    const fromMiddle = (x: number, y: number) => {
        const box = stage.current!.getBoundingClientRect();
        return {
            x: x - box.left - box.width / 2,
            y: y - box.top - box.height / 2,
        };
    };
    const zoom = (factor: number, x: number, y: number) => {
        const box = stage.current!.getBoundingClientRect();
        setView((old) => zoomAt(old, factor, x, y, box.width, box.height));
    };
    const move = (dx: number, dy: number) => {
        const box = stage.current!.getBoundingClientRect();
        setView((old) =>
            zoomAt(
                { ...old, x: old.x + dx, y: old.y + dy },
                1,
                0,
                0,
                box.width,
                box.height,
            ),
        );
    };

    const onMove = (event: React.PointerEvent) => {
        const before = fingers.current.get(event.pointerId);
        if (!before) return;
        const now = { x: event.clientX, y: event.clientY };
        const other = [...fingers.current].find(
            ([id]) => id !== event.pointerId,
        )?.[1];
        fingers.current.set(event.pointerId, now);
        if (!other) return move(now.x - before.x, now.y - before.y);
        const old = Math.hypot(before.x - other.x, before.y - other.y);
        const next = Math.hypot(now.x - other.x, now.y - other.y);
        if (!old) return;
        const middle = fromMiddle((now.x + other.x) / 2, (now.y + other.y) / 2);
        zoom(next / old, middle.x, middle.y);
        move((now.x - before.x) / 2, (now.y - before.y) / 2);
    };
    const lift = (event: React.PointerEvent) =>
        fingers.current.delete(event.pointerId);

    const show = (next: number) => {
        setIndex((next + pictures.length) % pictures.length);
        setView(START);
    };

    return (
        <dialog
            ref={dialog}
            aria-label="Photo"
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            onPointerDown={(event) => event.stopPropagation()}
            className="pointer-events-auto m-0 h-dvh max-h-none w-screen max-w-none bg-background p-0 text-foreground"
        >
            <div className="flex h-full flex-col gap-2 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-[max(0.5rem,env(safe-area-inset-top))]">
                {picture.caption && (
                    <p className="text-center text-[15px] font-semibold">
                        {picture.caption}
                        {pictures.length > 1 &&
                            `, ${index + 1} of ${pictures.length}`}
                    </p>
                )}
                <div
                    ref={stage}
                    className="relative min-h-0 flex-1 touch-none select-none overflow-hidden"
                    onPointerDown={(event) => {
                        event.currentTarget.setPointerCapture(event.pointerId);
                        fingers.current.set(event.pointerId, {
                            x: event.clientX,
                            y: event.clientY,
                        });
                    }}
                    onPointerMove={onMove}
                    onPointerUp={lift}
                    onPointerCancel={lift}
                    onDoubleClick={(event) => {
                        const at = fromMiddle(event.clientX, event.clientY);
                        if (view.scale > 1) setView(START);
                        else zoom(2.5, at.x, at.y);
                    }}
                >
                    <img
                        src={picture.url}
                        alt={`Photo ${index + 1} of ${pictures.length}`}
                        draggable={false}
                        className="h-full w-full object-contain"
                        style={{
                            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
                        }}
                    />
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                    {pictures.length > 1 && (
                        <button
                            type="button"
                            aria-label="Previous photo"
                            className={actionClass}
                            onClick={() => show(index - 1)}
                        >
                            <ChevronLeft aria-hidden className="size-5" />
                        </button>
                    )}
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() =>
                            view.scale > 1 ? setView(START) : zoom(2.5, 0, 0)
                        }
                    >
                        <ZoomIn aria-hidden className="size-5" />
                        {view.scale > 1 ? "Fit" : "Zoom"}
                    </button>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() =>
                            void savePicture(photoFile(picture.blob, index))
                        }
                    >
                        <Download aria-hidden className="size-5" />
                        Save
                    </button>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={onClose}
                    >
                        <X aria-hidden className="size-5" />
                        Close
                    </button>
                    {pictures.length > 1 && (
                        <button
                            type="button"
                            aria-label="Next photo"
                            className={actionClass}
                            onClick={() => show(index + 1)}
                        >
                            <ChevronRight aria-hidden className="size-5" />
                        </button>
                    )}
                </div>
            </div>
        </dialog>
    );
};
