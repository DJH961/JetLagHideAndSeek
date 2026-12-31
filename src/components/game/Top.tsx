/**
 * The one row on top of the map, whatever goes on: the clock, what matters most
 * now, and an icon for everything else. The full lines are in the list below
 * it, which lies over the map instead of pushing it down.
 */
import { useStore } from "@nanostores/react";
import { type ReactNode, useEffect, useRef } from "react";

import { Ban, ChevronDown } from "@/components/icons";
import {
    leadOf,
    markSeen,
    setTopItem,
    startTop,
    type TopItem,
    topItems,
    topNews,
    topOpen,
    topUnseen,
} from "@/lib/topItems";
import { cn } from "@/lib/utils";

import { IconTile, TONES } from "./Line";

/** Put beside a line of the list: what the row says of it. */
export const Top = ({
    id,
    rank,
    Icon,
    text,
    end,
    tone,
    quiet,
    blocks,
    about,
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
            blocks,
            about,
            onTap: taps ? () => tap.current?.() : undefined,
        });
    }, [id, rank, Icon, text, end, tone, quiet, blocks, about?.join(), taps]);
    useEffect(() => () => setTopItem(id, null), [id]);
    return null;
};

/** Icons shown for the rest; the list has them all. */
const MAX_ICONS = 2;
/** A tap so soon after the words changed was meant for those before. */
const CHANGED_MS = 400;

const focus =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Until somebody has looked. The label says it in words. */
const NewDot = () => (
    <span
        aria-hidden
        className="absolute -right-1.5 -top-1.5 size-3 rounded-full border-2 border-card bg-ring"
    />
);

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
    const news = useStore(topNews);
    const unseen = useStore(topUnseen);
    const open = useStore(topOpen);
    const ref = useRef<HTMLDivElement>(null);

    // After those of the lines, which tell what is there from the start
    useEffect(() => startTop(), []);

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

    const lead = leadOf(items, news);
    const others = items.filter((x) => x !== lead);
    const toggle = () => topOpen.set(!topOpen.get());
    // Alone and with a way straight to it, there is nothing to list
    const list = others.length > 0 || (!!lead && !lead.onTap);
    // Something new has the room for its words
    const icons = news.length && others.length > 2 ? 1 : MAX_ICONS;
    const more = others.slice(icons);
    const isNew = (x: TopItem) => unseen.includes(x.id);

    const changedAt = useRef(0);
    const leadId = lead?.id;
    useEffect(() => {
        changedAt.current = Date.now();
    }, [leadId]);

    // Only the map is shown in fullscreen, which would hide the row
    const calls = news.length > 0 && !!lead?.tone;
    useEffect(() => {
        if (calls && document.fullscreenElement) {
            void document.exitFullscreen();
        }
    }, [calls]);

    const tapLead = () => {
        if (!lead?.onTap || Date.now() - changedAt.current < CHANGED_MS) {
            return toggle();
        }
        markSeen(lead.id);
        topOpen.set(false);
        lead.onTap();
    };

    return (
        <div ref={ref} className="relative">
            <div className={cn("flex", items.length && "h-11")}>
                {clock(!lead)}
                {lead && (
                    <button
                        key={lead.id}
                        type="button"
                        className={cn(
                            "jl-appear group/lead flex min-w-0 flex-1 items-center py-1 text-left",
                            !list && "pr-1",
                            focus,
                        )}
                        aria-expanded={lead.onTap ? undefined : open}
                        onClick={tapLead}
                    >
                        <span
                            className={cn(
                                "relative flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 text-[15px] font-semibold",
                                lead.tone
                                    ? TONES[lead.tone]
                                    : "bg-secondary/60",
                            )}
                        >
                            <span className="relative shrink-0">
                                <lead.Icon
                                    aria-hidden
                                    className="size-[18px]"
                                />
                                {isNew(lead) && !news.includes(lead.id) && (
                                    <NewDot />
                                )}
                            </span>
                            <span className="min-w-0 flex-1 truncate">
                                {lead.text}
                            </span>
                            {lead.blocks && (
                                <Ban
                                    role="img"
                                    aria-label="No questions"
                                    className="size-4 shrink-0"
                                />
                            )}
                            {lead.end && (
                                <span className="shrink-0 tabular-nums">
                                    {lead.end}
                                </span>
                            )}
                        </span>
                    </button>
                )}
                {list && (
                    <button
                        type="button"
                        aria-expanded={open}
                        aria-label={
                            others.length
                                ? `Also: ${others.map((x) => x.text + (isNew(x) ? ", new" : "")).join(", ")}`
                                : "Details"
                        }
                        className={cn(
                            "flex min-w-11 shrink-0 items-center justify-center gap-1.5 px-2",
                            focus,
                        )}
                        onClick={toggle}
                    >
                        {others.slice(0, icons).map((x) => (
                            <span key={x.id} className="relative">
                                <IconTile
                                    Icon={x.Icon}
                                    tone={x.tone}
                                    className="size-7 rounded-md [&>svg]:size-4"
                                />
                                {isNew(x) && <NewDot />}
                            </span>
                        ))}
                        {more.length > 0 && (
                            <span className="relative px-0.5 text-[13px] font-semibold tabular-nums">
                                +{more.length}
                                {more.some(isNew) && <NewDot />}
                            </span>
                        )}
                        <ChevronDown
                            aria-hidden
                            className={cn(
                                "size-4 text-muted-foreground transition-transform motion-reduce:transition-none",
                                open && "rotate-180",
                            )}
                        />
                    </button>
                )}
            </div>
            {/* What comes up is read out, but not each second of a time */}
            <div role="status" className="sr-only">
                {lead?.text.replace(/\d+(:\d+)+/g, "")}
            </div>
            <div
                className={cn(
                    "absolute inset-x-0 top-full max-h-[70dvh] divide-y divide-border overflow-y-auto overscroll-contain rounded-b-2xl border-y border-border bg-card shadow-2xl",
                    // Not `hidden`: a sheet opened from the row is in here,
                    // and it would block the whole app without being seen
                    !open &&
                        "invisible h-0 overflow-hidden border-0 [&_dialog]:visible",
                )}
            >
                {children}
            </div>
        </div>
    );
};
