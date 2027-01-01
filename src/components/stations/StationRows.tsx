/** Stations and lines as rows, as the Stations tab shows them everywhere. */
import { useStore } from "@nanostores/react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { shownStation } from "@/components/hider/stationsController";
import { actionClass } from "@/components/hider/styles";
import {
    Check,
    ChevronRight,
    EyeOff,
    type LucideIcon,
    Route,
    ScanSearch,
    Undo2,
} from "@/components/icons";
import { LineBadge } from "@/components/LineBadge";
import { shownLines, switched } from "@/components/map/lineOverlay";
import { Row } from "@/components/tabs/parts";
import { hider } from "@/lib/hider";
import { cn } from "@/lib/utils";
import type { StationPlace } from "@/maps/api";
import { type Line, type LineMode, loadStopOrder } from "@/maps/lines";
import type { Badge } from "@/maps/stopLines";

import { searchZone, toggleDisregard } from "./stationActions";
import { alongLine, idOf, nameOf, openStation, useData } from "./stationData";
import { LineBadges } from "./StopLines";

/** Rows drawn at first. */
const PAGE = 50;

export const MODE_NAMES: Record<LineMode, [string, string]> = {
    train: ["Train", "Trains"],
    tram: ["Tram", "Trams"],
    bus: ["Bus", "Buses"],
    ferry: ["Ferry", "Ferries and ships"],
    funicular: ["Funicular", "Funiculars"],
};

/** "Bus 14"; ferries and funiculars have names, not numbers. */
export const lineTitle = ({ mode, ref }: Pick<Line, "mode" | "ref">) =>
    mode === "ferry" || mode === "funicular"
        ? ref
        : `${MODE_NAMES[mode][0]} ${ref}`;

/** More rows only when asked for: hundreds would slow a phone down. */
export function Paged<T>({
    items,
    children,
}: {
    items: T[];
    children: (item: T) => ReactNode;
}) {
    const [shown, setShown] = useState(PAGE);
    return (
        <>
            {items.slice(0, shown).map(children)}
            {items.length > shown && (
                <div className="p-2">
                    <button
                        type="button"
                        className={cn(actionClass, "w-full")}
                        onClick={() => setShown(shown + PAGE)}
                    >
                        Show more ({items.length - shown} left)
                    </button>
                </div>
            )}
        </>
    );
}

const RowButton = ({
    icon: Icon,
    label,
    about,
    main,
    onClick,
}: {
    icon: LucideIcon;
    label: string;
    /** For screen readers. */
    about: string;
    main?: boolean;
    onClick: () => void;
}) => (
    <button
        type="button"
        aria-label={about}
        onClick={onClick}
        className={cn(
            "flex min-h-11 min-w-11 flex-col items-center justify-center gap-1 rounded-md px-1 text-xs leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            main
                ? "bg-primary font-semibold text-primary-foreground hover:bg-primary/90"
                : "border border-input bg-background text-foreground hover:bg-accent",
        )}
    >
        <Icon className="size-4" aria-hidden />
        {label}
    </button>
);

/** Close to the edge, which leaves more room for the name. */
const Actions = ({ children }: { children: ReactNode }) => (
    <span className="-mr-2 flex shrink-0 items-center gap-1">{children}</span>
);

/** What a station still possible, or disregarded, offers in every list. */
const useRowActions = (place: StationPlace) => {
    const { out, possible, controls } = useData();
    const hiding = useStore(hider).enabled;
    const id = idOf(place);
    const name = nameOf(place);
    if (out.get(id)?.disregarded)
        return controls ? (
            <RowButton
                icon={Undo2}
                label="Bring back"
                about={`Bring back ${name}`}
                onClick={() => toggleDisregard(id, false)}
            />
        ) : null;
    if (!possible.has(id) || (hiding && !controls)) return null;
    return (
        <>
            {!hiding && (
                <RowButton
                    main
                    icon={ScanSearch}
                    label="Search"
                    about={`Search the zone of ${name}`}
                    onClick={() => searchZone(id)}
                />
            )}
            {controls && (
                <RowButton
                    icon={EyeOff}
                    label="Skip"
                    about={`Skip ${name}: disregard it`}
                    onClick={() => toggleDisregard(id, true)}
                />
            )}
        </>
    );
};

/** One station with its lines, or why it is out. */
export const StationRow = ({
    place,
    hint,
    quiet,
}: {
    place: StationPlace;
    hint?: ReactNode;
    /** Where the list itself says why they are out. */
    quiet?: boolean;
}) => {
    const { badgesOf, out } = useData();
    const actions = useRowActions(place);
    const marked = useStore(shownStation)?.id === idOf(place);
    const why = out.get(idOf(place))?.why;
    const badges = badgesOf(place);
    return (
        <Row
            strong={!why}
            title={
                <span className={cn(why && "text-muted-foreground")}>
                    {nameOf(place)}
                </span>
            }
            hint={
                hint || badges.length > 0 ? (
                    <>
                        {hint}
                        <LineBadges
                            badges={badges}
                            buttons={!!actions}
                            className="pt-0.5"
                        />
                    </>
                ) : undefined
            }
            value={actions || quiet ? undefined : why}
            arrow={actions ? undefined : "right"}
            selected={marked || undefined}
            onClick={() => openStation(place)}
            end={actions && <Actions>{actions}</Actions>}
        />
    );
};

/** The number of a line at the start of a row; long names are the title. */
export const isLong = (line: Pick<Line, "ref">) => line.ref.length > 9;

export const LineLead = ({ line }: { line: Pick<Line, "ref" | "color"> }) => (
    <span className="flex min-w-12 shrink-0">
        <LineBadge
            line={isLong(line) ? { ...line, ref: "\u00a0" } : line}
            stacked
        />
    </span>
);

/** Puts a line on the map or takes it off. */
export const ShowLine = ({
    line,
    onTap,
}: {
    line: Pick<Line, "id" | "ref" | "mode">;
    onTap?: () => void;
}) => {
    const on = useStore(shownLines).includes(line.id);
    return (
        <button
            type="button"
            aria-pressed={on}
            aria-label={`${lineTitle(line)} on the map`}
            onClick={() => {
                onTap?.();
                shownLines.set(switched(shownLines.get(), [line.id], !on));
            }}
            className={cn(
                "-mr-2 flex min-h-11 w-14 shrink-0 items-center justify-center gap-1 rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input bg-background hover:bg-accent",
            )}
        >
            <Route className="size-5" aria-hidden />
            {on && <Check className="size-4" aria-hidden />}
        </button>
    );
};

const Stop = ({
    place,
    color,
    rail,
}: {
    place: StationPlace;
    color: string;
    /** Of the line's way: which halves pass this stop. */
    rail: { above: boolean; below: boolean };
}) => {
    const { out, possible, known } = useData();
    const marked = useStore(shownStation)?.id === idOf(place);
    const why = out.get(idOf(place))?.why;
    // Without a reason it is not said to be out before all is worked out
    const isOut = !!why || (known && !possible.has(idOf(place)));
    const actions = useRowActions(place);
    return (
        <div
            className={cn(
                "relative flex items-center",
                marked && "bg-accent",
                actions && "min-h-[52px]",
            )}
        >
            {(rail.above || rail.below) && (
                <span
                    aria-hidden
                    className="pointer-events-none absolute left-[31px] z-[1] w-1.5"
                    style={{
                        background: color,
                        top: rail.above ? 0 : "50%",
                        bottom: rail.below ? 0 : "50%",
                    }}
                />
            )}
            <span
                aria-hidden
                className={cn(
                    "pointer-events-none absolute left-[27px] z-[1] size-3.5 rounded-full border-[3px]",
                    isOut
                        ? "border-muted-foreground bg-background"
                        : "border-[#14202b] bg-white shadow-[0_0_0_1px_#fff]",
                )}
            />
            <button
                type="button"
                aria-pressed={marked}
                onClick={() => openStation(place)}
                className={cn(
                    "flex min-h-11 min-w-0 flex-1 items-center gap-2 self-stretch py-1 pl-[60px] text-left text-[15px] leading-tight hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    actions ? "pr-2" : "pr-4",
                    isOut && "text-muted-foreground",
                )}
            >
                <span
                    className={cn(
                        "min-w-0 flex-1 break-words",
                        !isOut && "font-semibold",
                    )}
                >
                    {nameOf(place)}
                </span>
                {isOut ? (
                    <span className="max-w-[50%] shrink-0 text-right text-[13px] tabular-nums">
                        {why ?? "Out"}
                    </span>
                ) : (
                    !actions && (
                        <ChevronRight
                            aria-hidden
                            className="size-4 shrink-0 text-muted-foreground"
                        />
                    )
                )}
            </button>
            {actions && (
                <span className="flex shrink-0 py-1 pr-4">
                    <Actions>{actions}</Actions>
                </span>
            )}
        </div>
    );
};

/**
 * All stops of a line, those out hollow. From A to Z and without the line's
 * way as long as the order is not known, for example offline.
 */
export const LineStops = ({ line }: { line: Line | Badge }) => {
    const { places, lines, badgesOf, orders } = useData();
    const known = lines?.find((x) => x.id === line.id);
    const loaded = orders.get(line.id);
    const [own, setOwn] = useState<string[]>([]);
    useEffect(() => {
        if (!known || loaded) return;
        const controller = new AbortController();
        loadStopOrder(known, controller.signal)
            .then((found) => !controller.signal.aborted && setOwn(found))
            .catch(() => {});
        return () => controller.abort();
    }, [known, loaded]);
    const stops = useMemo(
        () => alongLine(line, places ?? [], badgesOf, loaded ?? own),
        [line, places, badgesOf, loaded, own],
    );
    return (
        <div className="bg-background py-1">
            <Paged items={stops}>
                {({ place, inOrder }) => {
                    const i = stops.findIndex((x) => x.place === place);
                    return (
                        <Stop
                            key={idOf(place)}
                            place={place}
                            color={line.color ?? "hsl(var(--muted-foreground))"}
                            rail={{
                                above: inOrder && i > 0,
                                below: inOrder && !!stops[i + 1]?.inOrder,
                            }}
                        />
                    );
                }}
            </Paged>
        </div>
    );
};

/** True once an element was in view; forgotten while inactive. */
const useSeen = (active: boolean) => {
    const ref = useRef<HTMLDivElement>(null);
    const [seen, setSeen] = useState(false);
    useEffect(() => {
        if (!active) return setSeen(false);
        if (seen || !ref.current) return;
        const observer = new IntersectionObserver(
            ([entry]) => entry.isIntersecting && setSeen(true),
            { rootMargin: "600px" },
        );
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, [seen, active]);
    return [ref, seen] as const;
};

/** What a row folds open is only drawn once in view, as it can be long. */
export const Folding = ({
    open,
    height,
    row,
    children,
}: {
    open: boolean;
    /** About how high it gets, in pixels. */
    height: number;
    row: ReactNode;
    children: ReactNode;
}) => {
    const [ref, seen] = useSeen(open);
    return (
        <div
            ref={ref}
            // Rows out of view cost a phone nothing
            style={
                open
                    ? undefined
                    : {
                          contentVisibility: "auto",
                          containIntrinsicSize: "auto 53px",
                      }
            }
        >
            {row}
            {open && (
                <div className="border-t">
                    {seen ? children : <div style={{ height }} />}
                </div>
            )}
        </div>
    );
};

const possibleText = (n: number | undefined) =>
    n === undefined ? undefined : `${n} possible`;

/** A line with a button for the map; opened, it shows its stops. */
export const LineRow = ({
    line,
    open,
    onToggle,
}: {
    line: Line;
    open: boolean;
    onToggle: () => void;
}) => {
    const { counts, ends } = useData();
    const way = ends.get(line.id);
    const left = possibleText(counts?.get(line.id));
    const name = isLong(line) ? line.ref : undefined;
    // A bus is told by its number alone
    const title = [name, way].filter(Boolean).join(", ");
    const lead = <LineLead line={line} />;
    return (
        <Folding
            open={open}
            height={44 * Math.min(line.stops.size, PAGE)}
            row={
                <Row
                    lead={
                        <span className="flex max-[359px]:hidden">{lead}</span>
                    }
                    strong={!!title}
                    title={
                        <>
                            {/* Narrow phones need the width for the names */}
                            <span className="mb-1 hidden max-[359px]:flex">
                                {lead}
                            </span>
                            {title || left || MODE_NAMES[line.mode][0]}
                        </>
                    }
                    hint={title ? left : undefined}
                    label={[lineTitle(line), way, left]
                        .filter(Boolean)
                        .join(", ")}
                    arrow={open ? "up" : "down"}
                    onClick={onToggle}
                    end={<ShowLine line={line} />}
                />
            }
        >
            <LineStops line={line} />
        </Folding>
    );
};
