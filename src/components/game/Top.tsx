/**
 * The one row on top of the map, whatever goes on: the clock, what matters most
 * now, and an icon for everything else. The full lines are in the list below
 * it, which lies over the map instead of pushing it down.
 */
import { useStore } from "@nanostores/react";
import { type ReactNode, useEffect, useRef } from "react";

import { Ban, ChevronDown, Skull } from "@/components/icons";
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

import { Fit } from "./Fit";
import { IconTile, TONES } from "./Line";
import { AskBadge, AskPlate, CurseBadge } from "./Plates";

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
    sub,
    kind,
    of,
    done,
    scheduled,
    mine,
    count,
    say,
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
            sub,
            kind,
            of,
            done,
            scheduled,
            mine,
            count,
            say,
            onTap: taps ? () => tap.current?.() : undefined,
        });
    }, [
        id,
        rank,
        Icon,
        text,
        end,
        tone,
        quiet,
        blocks,
        about?.join(),
        sub,
        kind,
        of,
        done,
        scheduled,
        mine,
        count,
        say,
        taps,
    ]);
    useEffect(() => () => setTopItem(id, null), [id]);
    return null;
};

/** Icons shown for the rest; the list has them all. */
const MAX_ICONS = 2;
/** So wide, two of them fit beside a plate. */
const ROOMY = 390;
/** A tap so soon after the words changed was meant for those before. */
const CHANGED_MS = 400;

/** How large the row is: the less it has to say, the larger. */
export type BarSize = "large" | "middle" | "small";
const ROW = { large: "h-14", middle: "h-12", small: "h-11" };

const focus =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Until somebody has looked. The label says it in words. */
const NewDot = () => (
    <span
        aria-hidden
        className="absolute -right-1.5 -top-1.5 size-3 rounded-full border-2 border-card bg-ring"
    />
);

/** Questions and curses have a look of their own. */
const isCurse = (x: TopItem) => x.tone === "curse";
const hasPlate = (x: TopItem) => !!x.kind || isCurse(x);

/** What the row says in words. */
const Lead = ({
    item,
    crowded,
    size,
}: {
    item: TopItem;
    crowded: boolean;
    size: BarSize;
}) => {
    const roomy = size !== "small";
    const height = roomy ? "h-9" : "h-8";
    const { Icon, text, sub, end, kind, count = 1 } = item;
    if (kind) {
        return (
            <AskPlate
                kind={kind}
                of={item.of}
                Icon={Icon}
                name={
                    <Fit
                        max={roomy ? 15 : 13}
                        oneLine={!!sub}
                        className="font-show"
                    >
                        {text}
                    </Fit>
                }
                sub={sub}
                done={item.done}
                scheduled={item.scheduled}
                pop
                className={height}
                tile={roomy ? "w-9 [&>svg]:size-6" : "w-8 [&>svg]:size-5"}
            />
        );
    }
    if (isCurse(item)) {
        return (
            <span
                className={cn(
                    "jl-torn flex min-w-0 items-center gap-1.5 bg-curse px-2.5 text-curse-foreground",
                    height,
                )}
            >
                <span className="min-w-0 flex-1">
                    <Fit
                        max={roomy ? 15 : 13}
                        oneLine={!!sub}
                        className="font-show"
                    >
                        {text}
                    </Fit>
                    {sub && (
                        <span className="block whitespace-nowrap text-[12px] font-semibold leading-[1.15] tabular-nums">
                            {sub}
                        </span>
                    )}
                </span>
                {item.blocks && (
                    <Ban
                        role="img"
                        aria-label="No questions"
                        className="size-4 shrink-0"
                    />
                )}
                {crowded && count > 1 ? (
                    <span className="shrink-0 font-show text-[13px]">
                        +{count - 1}
                    </span>
                ) : (
                    <Skull aria-hidden className="size-5 shrink-0" />
                )}
            </span>
        );
    }
    return (
        <span
            className={cn(
                "flex min-w-0 flex-1 items-center gap-2 rounded-[5px] px-2 font-semibold",
                height,
                item.tone ? TONES[item.tone] : "bg-secondary",
            )}
        >
            <Icon aria-hidden className="size-[18px] shrink-0" />
            <Fit max={15} min={12} className="flex-1">
                {text}
            </Fit>
            {item.blocks && (
                <Ban
                    role="img"
                    aria-label="No questions"
                    className="size-4 shrink-0"
                />
            )}
            {end && (
                <span className="shrink-0 text-[15px] tabular-nums">{end}</span>
            )}
        </span>
    );
};

/** One of the rest, small. */
const Badge = ({ item }: { item: TopItem }) =>
    item.kind ? (
        <AskBadge
            kind={item.kind}
            of={item.of}
            Icon={item.Icon}
            end={item.end}
            done={item.done}
            scheduled={item.scheduled}
        />
    ) : isCurse(item) ? (
        <CurseBadge count={item.count} />
    ) : (
        <IconTile
            Icon={item.Icon}
            tone={item.tone}
            className="size-7 rounded-md [&>svg]:size-4"
        />
    );

export const TopRow = ({
    clock,
    children,
}: {
    /** The clock; how much room it gets depends on the rest. */
    clock: (
        alone: boolean,
        crowded: boolean,
        size: BarSize,
        endgame: boolean,
    ) => ReactNode;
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
    // Always in the same place, right beside the clock
    const endgame = items.find(
        (x) => x.id === "endgame" && x.quiet && x !== lead,
    );
    const rest = items.filter((x) => x !== lead && x !== endgame);
    const others = [
        ...rest.filter(hasPlate),
        ...rest.filter((x) => !hasPlate(x)),
    ];
    const toggle = () => topOpen.set(!topOpen.get());
    // Alone and with a way straight to it, there is nothing to list
    const list = others.length > 0 || !!endgame || (!!lead && !lead.onTap);
    const crowded = others.length > 0;
    const moreCurses =
        !!lead && isCurse(lead) && !crowded ? (lead.count ?? 1) - 1 : 0;
    // Something new has the room for its words, and a plate needs it
    const icons =
        others.length > 1 &&
        ((news.length && others.length > 2) || (lead && hasPlate(lead)))
            ? news.length || window.innerWidth < ROOMY
                ? 1
                : MAX_ICONS
            : MAX_ICONS;
    // One more icon is no wider than "+1"
    const shown = others.slice(
        0,
        others.length === icons + 1 ? icons + 1 : icons,
    );
    const more = others.slice(shown.length);
    const size: BarSize = !items.length
        ? "large"
        : crowded || window.innerWidth < 360
          ? "small"
          : "middle";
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
            <div className={cn("flex", items.length && ROW[size])}>
                {clock(!lead, others.some(hasPlate), size, !!endgame)}
                {lead && (
                    <button
                        key={lead.id}
                        type="button"
                        className={cn(
                            "flex min-w-0 flex-1 items-center py-1 text-left",
                            // Its plate comes in by itself
                            !lead.kind && "jl-appear",
                            hasPlate(lead) && "justify-end",
                            !list && "pr-2",
                            focus,
                        )}
                        aria-expanded={lead.onTap ? undefined : open}
                        aria-label={lead.say && [lead.say, lead.sub].join(". ")}
                        onClick={tapLead}
                    >
                        <span
                            className={cn(
                                "relative flex min-w-0",
                                !hasPlate(lead) && "flex-1",
                            )}
                        >
                            <Lead item={lead} crowded={crowded} size={size} />
                            {isNew(lead) &&
                                !lead.done &&
                                !news.includes(lead.id) && <NewDot />}
                        </span>
                    </button>
                )}
                {list && (
                    <button
                        type="button"
                        aria-expanded={open}
                        aria-label={
                            others.length || endgame
                                ? `Also: ${[...(endgame ? [endgame] : []), ...others].map((x) => (x.say ?? x.text) + (isNew(x) ? ", new" : "")).join(", ")}`
                                : "Details"
                        }
                        className={cn(
                            "flex min-w-11 shrink-0 items-center justify-center gap-1 px-1.5",
                            focus,
                        )}
                        onClick={toggle}
                    >
                        {moreCurses > 0 && (
                            <CurseBadge count={moreCurses} more />
                        )}
                        {shown.map((x) => (
                            <span key={x.id} className="relative">
                                <Badge item={x} />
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
                                "size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
                                open && "rotate-180",
                            )}
                        />
                    </button>
                )}
            </div>
            {/* What comes up is read out, but not each second of a time */}
            <div role="status" className="sr-only">
                {(lead?.say ?? lead?.text)?.replace(/\d+(:\d+)+/g, "")}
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
