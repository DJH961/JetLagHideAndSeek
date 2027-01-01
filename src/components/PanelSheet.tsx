import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import {
    type FocusEvent,
    type PointerEvent,
    type ReactNode,
    useEffect,
    useRef,
    useState,
} from "react";

import { ArrowLeft, X } from "@/components/icons";
import { panel, panelSize } from "@/lib/appearance";
import { back, pageHeads, type SheetPanel } from "@/lib/panelPages";
import { cn } from "@/lib/utils";

import { RulesIcon } from "./curses/RulesIcon";

const TITLES: Record<SheetPanel, string> = {
    questions: "Questions",
    stations: "Stations",
    hider: "Hideout",
    share: "Game",
    settings: "Settings",
};

/** Where the open panel can put its own buttons, with `createPortal`. */
export const headerSlot = atom<HTMLElement | null>(null);
const setHeaderSlot = (element: HTMLElement | null) => headerSlot.set(element);

/** Height of the half sheet; globals.css lifts the map's credits by it. */
const HALF = "55%";
const DRAG_THRESHOLD = 50;
/** A short pull or a flick is enough to leave the full height. */
const PULL = 24;
const FLICK = 0.4;
const TEXT_FIELD =
    'textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="range"]):not([type="file"])';

/**
 * Whether a text field has the keyboard. Asked of the page each time, as a
 * field which is removed or hidden sends no blur.
 */
export const typingIn = (active: Element | null, sheet: Element | null) =>
    !!active &&
    active.matches(TEXT_FIELD) &&
    !active.closest("[hidden]") &&
    active.getClientRects().length > 0 &&
    // Dialogs of a panel are elsewhere in the page
    (!!sheet?.contains(active) ||
        !!active.closest("[role=dialog], [role=alertdialog]"));

/** Reports changes of `typingIn`; returns the way to stop. */
export const watchTyping = (
    page: Document,
    sheet: () => Element | null,
    report: (typing: boolean) => void,
) => {
    let typing = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const set = (value: boolean) => {
        clearTimeout(timer);
        timer = undefined;
        typing = value;
        report(value);
        // Only while typing, as the map changes the page all the time
        observer.disconnect();
        if (!value) return;
        observer.observe(page.body, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ["hidden", "disabled", "class"],
        });
    };
    const now = () => typingIn(page.activeElement, sheet());
    const check = () => {
        if (now()) {
            if (!typing || timer !== undefined) set(true);
        } else if (typing && timer === undefined) {
            // Delayed, so a tap on a button lands before the sheet shrinks
            timer = setTimeout(() => set(now()), 250);
        }
    };
    page.addEventListener("focusin", check);
    page.addEventListener("focusout", check);
    const observer = new MutationObserver(check);
    report(false);
    check();
    return () => {
        clearTimeout(timer);
        observer.disconnect();
        page.removeEventListener("focusin", check);
        page.removeEventListener("focusout", check);
    };
};

/** Where a drag of the header leaves the sheet; null when it stays. */
export const snapAfter = (
    full: boolean,
    dy: number,
    /** Pixels per millisecond at the end, downwards positive. */
    speed: number,
    room: number,
): "full" | "half" | "map" | null => {
    if (dy < -DRAG_THRESHOLD || (dy < -PULL && speed < -FLICK)) return "full";
    const flick = dy > 8 && speed > FLICK;
    // Only a long pull goes past half in one go
    if (full)
        return dy > room * 0.55 ? "map" : dy > PULL || flick ? "half" : null;
    return dy > DRAG_THRESHOLD || flick ? "map" : null;
};

/** Whether content under a finger is at its top, so that a pull moves us. */
const atTop = (from: Element, to: Element) => {
    for (let at: Element | null = from; at; at = at.parentElement) {
        if (at.scrollTop > 0) return false;
        if (at === to) break;
    }
    return !from.closest(
        "input, textarea, select, [draggable=true], [role=slider], [data-no-drag]",
    );
};

/**
 * The open panel: a sheet over the lower part of the map on phones, a column
 * beside it on wide screens. All panels stay mounted so loading goes on.
 */
export const PanelSheet = ({
    panels,
    typing,
    onTypingChange,
}: {
    panels: Record<SheetPanel, ReactNode>;
    /** A text field has the on-screen keyboard: use the whole height. */
    typing: boolean;
    onTypingChange: (typing: boolean) => void;
}) => {
    const $panel = useStore(panel);
    const $size = useStore(panelSize);
    const sheet = useRef<HTMLElement>(null);
    const drag = useRef<{
        y: number;
        height: number;
        moved: boolean;
        last: { y: number; t: number };
        speed: number;
    }>(null);
    const pull = useRef<{ x: number; y: number }>(null);
    const [dragHeight, setDragHeight] = useState<number | null>(null);
    const full = $size === "full" || typing;
    const heads = useStore(pageHeads);
    const head = $panel === "map" ? undefined : heads[$panel];
    const page = head?.page ?? null;
    const title =
        $panel === "map" ? undefined : (head?.title ?? TITLES[$panel]);
    const heading = useRef<HTMLHeadingElement>(null);
    // What was tapped is gone, and with it the place of the keyboard's focus
    const last = useRef({ $panel, page });
    useEffect(() => {
        const before = last.current;
        last.current = { $panel, page };
        if (before.$panel !== $panel || before.page === page) return;
        const active = document.activeElement;
        if (active === document.body || !active?.getClientRects().length)
            heading.current?.focus({ preventScroll: true });
    }, [$panel, page]);

    const toggleSize = () => panelSize.set(full ? "half" : "full");

    const onPointerDown = (e: PointerEvent) => {
        if ((e.target as Element).closest("[data-no-drag]")) return;
        drag.current = {
            y: e.clientY,
            height: sheet.current!.offsetHeight,
            moved: false,
            last: { y: e.clientY, t: e.timeStamp },
            speed: 0,
        };
    };
    const onPointerMove = (e: PointerEvent) => {
        const start = drag.current;
        if (!start) return;
        const dy = e.clientY - start.y;
        if (!start.moved) {
            if (Math.abs(dy) < 8) return;
            start.moved = true;
            e.currentTarget.setPointerCapture(e.pointerId);
        }
        const dt = e.timeStamp - start.last.t;
        if (dt > 0) start.speed = (e.clientY - start.last.y) / dt;
        start.last = { y: e.clientY, t: e.timeStamp };
        setDragHeight(Math.max(56, start.height - dy));
    };
    const onPointerUp = (e: PointerEvent) => {
        const start = drag.current;
        drag.current = null;
        setDragHeight(null);
        if (!start?.moved) return;
        const dy = e.clientY - start.y;
        const room = sheet.current!.parentElement!.offsetHeight;
        // A finger which rested before lifting did not flick
        const speed = e.timeStamp - start.last.t > 100 ? 0 : start.speed;
        const next = snapAfter(full, dy, speed, room);
        if (next === "map") panel.set("map");
        else if (next) panelSize.set(next);
    };

    const onFocus = (e: FocusEvent) => {
        const field = e.target;
        if (!window.matchMedia("(pointer: coarse)").matches) return;
        if (!field.matches(TEXT_FIELD)) return;
        // After the keyboard has opened
        window.setTimeout(
            () => field.scrollIntoView({ block: "nearest" }),
            300,
        );
    };
    useEffect(() => {
        if (!window.matchMedia("(pointer: coarse)").matches) return;
        return watchTyping(document, () => sheet.current, onTypingChange);
    }, [$panel, onTypingChange]);

    return (
        <aside
            ref={sheet}
            aria-label={title}
            data-tutorial-id="panel-sheet"
            onFocus={onFocus}
            style={
                {
                    "--sheet-height":
                        dragHeight !== null
                            ? `${dragHeight}px`
                            : full
                              ? "100%"
                              : HALF,
                } as React.CSSProperties
            }
            className={cn(
                "absolute inset-x-0 bottom-0 z-[1030] flex h-[var(--sheet-height)] max-h-full flex-col border-t bg-background shadow-[0_-4px_12px_rgb(0_0_0/0.18)]",
                "md:static md:order-first md:h-full md:w-[400px] md:shrink-0 md:border-r md:border-t-0 md:shadow-none",
                dragHeight === null &&
                    "transition-[height] duration-200 ease-out motion-reduce:transition-none",
                $panel === "map" && "hidden",
            )}
        >
            <header
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                className={cn(
                    "shrink-0 select-none border-b bg-card max-md:touch-none",
                    full && "max-md:pt-[env(safe-area-inset-top)]",
                )}
            >
                <div className="relative flex min-h-11 items-center gap-1 pl-4 pr-1">
                    {/* The drag handle, within the header's one row */}
                    <button
                        type="button"
                        aria-label={
                            full ? "Make panel smaller" : "Make panel bigger"
                        }
                        onClick={toggleSize}
                        className="absolute inset-y-0 left-1/2 flex w-20 -translate-x-1/2 items-start justify-center rounded-md pt-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:hidden"
                    >
                        <span className="h-1 w-10 rounded-full bg-input" />
                    </button>
                    {page !== null && (
                        <button
                            data-no-drag
                            type="button"
                            aria-label="Back"
                            onClick={() => back()}
                            className="relative -ml-3 flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <ArrowLeft className="size-5" aria-hidden />
                        </button>
                    )}
                    <h2
                        ref={heading}
                        tabIndex={-1}
                        onClick={toggleSize}
                        // A long one stays small letters, capitals would cut it off
                        className={cn(
                            "outline-none min-w-0 flex-1 truncate",
                            (title?.length ?? 0) <= 18
                                ? "font-show text-[14px]"
                                : "text-[15px] font-semibold",
                        )}
                    >
                        {title}
                    </h2>
                    {/* Above the handle, where a narrow screen makes them meet */}
                    <div
                        ref={setHeaderSlot}
                        className="relative flex shrink-0 items-center"
                    />
                    {head?.rules !== undefined && (
                        <div
                            data-no-drag
                            className="relative -mr-1 flex shrink-0 items-center"
                        >
                            <RulesIcon section={head.rules} />
                        </div>
                    )}
                    <button
                        data-no-drag
                        type="button"
                        aria-label="Close panel"
                        onClick={() => panel.set("map")}
                        className="relative flex size-10 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <X className="size-5" aria-hidden />
                    </button>
                </div>
            </header>
            {(Object.keys(TITLES) as SheetPanel[]).map((id) => (
                <div
                    key={id}
                    data-panel-scroll
                    hidden={$panel !== id}
                    // A size container, so that content can be as tall as `100cqh`
                    className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain [container-type:size]"
                    // Pulling down content which is at its top moves the sheet
                    onTouchStart={(e) => {
                        const touch = e.touches[0];
                        pull.current =
                            e.touches.length === 1 &&
                            atTop(e.target as Element, e.currentTarget)
                                ? { x: touch.clientX, y: touch.clientY }
                                : null;
                    }}
                    onTouchEnd={(e) => {
                        const start = pull.current;
                        pull.current = null;
                        if (!start || !full || typing) return;
                        const touch = e.changedTouches[0];
                        const dy = touch.clientY - start.y;
                        if (
                            dy > 70 &&
                            Math.abs(touch.clientX - start.x) < dy / 2
                        ) {
                            panelSize.set("half");
                        }
                    }}
                >
                    {panels[id]}
                </div>
            ))}
        </aside>
    );
};
