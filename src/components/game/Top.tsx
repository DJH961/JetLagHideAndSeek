/**
 * The one row on top of the map, whatever goes on: the clock, what matters most
 * now, and an icon for everything else. The full lines are in the list below
 * it, which lies over the map instead of pushing it down.
 */
import { useStore } from "@nanostores/react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import { CURSE_NAME } from "@/components/curses/CurseHead";
import { setTopItem, type TopItem, topItems, topOpen } from "@/lib/topItems";
import { cn } from "@/lib/utils";

/** Put into a line of the list: what the row says of it. */
export const Top = ({
    id,
    rank,
    Icon,
    text,
    end,
    tone,
    quiet,
    onTap,
}: TopItem) => {
    const tap = useRef(onTap);
    tap.current = onTap;
    const taps = !!onTap;
    useEffect(() => {
        setTopItem(id, {
            id,
            rank,
            Icon,
            text,
            end,
            tone,
            quiet,
            onTap: taps ? () => tap.current?.() : undefined,
        });
    }, [id, rank, Icon, text, end, tone, quiet, taps]);
    useEffect(() => () => setTopItem(id, null), [id]);
    return null;
};

/** Icons shown for the rest; the list has them all. */
const MAX_ICONS = 2;

const focus =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

export const TopRow = ({
    clock,
    children,
}: {
    /** The clock; how much room it gets depends on the rest. */
    clock: (alone: boolean) => ReactNode;
    /** The lines, always there so that they can tell what they have to say. */
    children: ReactNode;
}) => {
    const items = useStore(topItems);
    const open = useStore(topOpen);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const close = (event: PointerEvent) => {
            const target = event.target as Element;
            // A sheet opened from the list keeps it
            if (ref.current?.contains(target) || target.closest("dialog")) {
                return;
            }
            topOpen.set(false);
        };
        document.addEventListener("pointerdown", close);
        return () => document.removeEventListener("pointerdown", close);
    }, [open]);

    const lead = items[0]?.quiet ? undefined : items[0];
    const others = lead ? items.slice(1) : items;
    const toggle = () => topOpen.set(!topOpen.get());
    // Alone and with a way straight to it, there is nothing to list
    const list = others.length > 0 || (!!lead && !lead.onTap);
    const Chevron = open ? ChevronUp : ChevronDown;

    return (
        <div ref={ref} className="relative">
            <div className={cn("flex", items.length && "h-11")}>
                {clock(!lead)}
                {lead && (
                    <button
                        type="button"
                        className={cn(
                            "flex min-w-0 flex-1 items-center gap-2 px-3 text-left text-[15px] font-semibold",
                            lead.tone === "ask" &&
                                "bg-primary text-primary-foreground",
                            lead.tone === "warn" &&
                                "bg-destructive text-destructive-foreground",
                            lead.tone === "curse" &&
                                "border-b-2 border-curse-rim bg-curse text-curse-foreground",
                            focus,
                        )}
                        aria-expanded={lead.onTap ? undefined : open}
                        onClick={lead.onTap ?? toggle}
                    >
                        <lead.Icon aria-hidden className="size-4 shrink-0" />
                        <span
                            className={cn(
                                "min-w-0 flex-1 truncate",
                                lead.tone === "curse" && CURSE_NAME,
                            )}
                        >
                            {lead.text}
                        </span>
                        {lead.end && (
                            <span className="shrink-0 tabular-nums">
                                {lead.end}
                            </span>
                        )}
                    </button>
                )}
                {list && (
                    <button
                        type="button"
                        aria-expanded={open}
                        aria-label={
                            others.length
                                ? `Also: ${others.map((x) => x.text).join(", ")}`
                                : "Details"
                        }
                        className={cn(
                            "flex min-w-11 shrink-0 items-center justify-center gap-1.5 px-2",
                            lead && "border-l border-border",
                            focus,
                        )}
                        onClick={toggle}
                    >
                        {others.slice(0, MAX_ICONS).map((x) => (
                            <span
                                key={x.id}
                                className={cn(
                                    "flex size-6 items-center justify-center rounded",
                                    x.tone === "curse" &&
                                        "bg-curse text-curse-foreground",
                                    x.tone === "ask" &&
                                        "bg-primary text-primary-foreground",
                                    x.tone === "warn" &&
                                        "bg-destructive text-destructive-foreground",
                                )}
                            >
                                <x.Icon aria-hidden className="size-4" />
                            </span>
                        ))}
                        {others.length > MAX_ICONS && (
                            <span className="text-[13px] font-semibold tabular-nums">
                                +{others.length - MAX_ICONS}
                            </span>
                        )}
                        <Chevron aria-hidden className="size-4" />
                    </button>
                )}
            </div>
            {/* What comes up is read out, but not each second of a time */}
            <div role="status" className="sr-only">
                {lead?.text.replace(/\d+(:\d+)+/g, "")}
            </div>
            <div
                className={cn(
                    "absolute inset-x-0 top-full max-h-[70dvh] divide-y divide-border overflow-y-auto border-b border-border bg-card shadow-xl",
                    !open && "hidden",
                )}
            >
                {children}
            </div>
        </div>
    );
};
