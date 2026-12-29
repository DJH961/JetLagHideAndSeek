/**
 * The lines of the game area, each to be switched on and off on the map. Those
 * without a station still possible are folded away below.
 */
import { useStore } from "@nanostores/react";
import _ from "lodash";
import { Check, ChevronDown, Square, SquareCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { zoneStatus } from "@/components/hider/stationsController";
import { actionClass } from "@/components/hider/styles";
import { useLines } from "@/components/hider/useLines";
import { LineBadge } from "@/components/LineBadge";
import {
    shownLines,
    shownLinesFailed,
    shownLinesRetry,
    switched,
} from "@/components/map/lineOverlay";
import {
    displayHidingZones,
    disregardedStations,
    trainStations,
} from "@/lib/context";
import { hider } from "@/lib/hider";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import type { StationPlace } from "@/maps/api";
import { type Line, type LineMode, loadStopOrders } from "@/maps/lines";

import { lineEnds, stationsPerLine } from "./linesInPlay";

const GROUPS: [LineMode, string][] = [
    ["train", "Train"],
    ["tram", "Tram"],
    ["bus", "Bus"],
];

/** Where each line goes, by line id; empty until known. */
const useEnds = (lines: Line[] | null, stations: StationPlace[] | null) => {
    const [ends, setEnds] = useState(new Map<string, string>());
    useEffect(() => {
        if (!lines || !stations) return;
        const controller = new AbortController();
        // Buses are many and shown by number only
        const named = lines.filter((x) => x.mode !== "bus");
        loadStopOrders(named, controller.signal)
            .then((orders) => {
                if (controller.signal.aborted) return;
                setEnds(
                    new Map(
                        named.map((line) => [
                            line.id,
                            lineEnds(orders.get(line.id) ?? [], stations),
                        ]),
                    ),
                );
            })
            // The numbers alone still work
            .catch(() => {});
        return () => controller.abort();
    }, [lines, stations]);
    return ends;
};

/** The same list as under "Still possible"; null while it is not worked out. */
const useStationsPerLine = (lines: Line[] | null) => {
    const circles = useStore(trainStations);
    const shown = useStore(displayHidingZones);
    const { state } = useStore(zoneStatus);
    const disregarded = useStore(disregardedStations);
    // Hiders in a room have no say in what the seekers disregard
    const hiding = useStore(hider).enabled;
    const inRoom = !!useStore(room);
    return useMemo(
        () =>
            lines && shown && state !== "error"
                ? stationsPerLine(
                      lines,
                      circles,
                      hiding && inRoom ? [] : disregarded,
                  )
                : null,
        [lines, circles, shown, state, disregarded, hiding, inRoom],
    );
};

type ListProps = {
    name: string;
    lines: Line[];
    counts: Map<string, number> | null;
    ends: Map<string, string>;
};

/** Rows which say where they go; buses, being many, as a grid of numbers. */
function Lines({ name, lines, counts, ends }: ListProps) {
    const chosen = useStore(shownLines);
    const grid = lines[0]?.mode === "bus";
    return (
        <div className={grid ? "grid grid-cols-4 gap-1" : "flex flex-col"}>
            {lines.map((line) => {
                const on = chosen.includes(line.id);
                const number = counts?.get(line.id);
                const way = ends.get(line.id);
                const Box = on ? SquareCheck : Square;
                return (
                    <button
                        key={line.id}
                        type="button"
                        aria-pressed={on}
                        aria-label={[
                            `${name} ${line.ref}`,
                            way,
                            number !== undefined && `${number} still possible`,
                        ]
                            .filter(Boolean)
                            .join(", ")}
                        className={cn(
                            "flex min-h-11 min-w-0 items-center rounded-md border-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            grid
                                ? "justify-center gap-0.5 border-border"
                                : "gap-2 border-transparent px-1 py-1 text-left",
                            // Names in place of a number need the room
                            grid && line.ref.length > 7 && "col-span-2",
                            grid && line.ref.length > 16 && "col-span-4",
                            on && "border-foreground bg-accent",
                        )}
                        onClick={() =>
                            shownLines.set(
                                switched(shownLines.get(), [line.id], !on),
                            )
                        }
                    >
                        {!grid && (
                            <Box aria-hidden className="size-4 shrink-0" />
                        )}
                        {grid && on && <Check aria-hidden className="size-4" />}
                        <LineBadge line={line} stacked />
                        {!grid && (
                            <span className="min-w-0 flex-1 break-words text-[13px] leading-tight">
                                {way}
                            </span>
                        )}
                        {!!number && (
                            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                                {number}
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}

function Group(props: ListProps) {
    const { name, lines } = props;
    const chosen = useStore(shownLines);
    const ids = lines.map((x) => x.id);
    const all = ids.every((id) => chosen.includes(id));
    return (
        <section className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
                <h4 className="text-[15px] font-semibold tabular-nums">
                    {name} ({lines.length})
                </h4>
                <button
                    type="button"
                    className={cn(actionClass, "text-[13px]")}
                    onClick={() =>
                        shownLines.set(switched(shownLines.get(), ids, !all))
                    }
                >
                    {all ? "Hide all" : "Show all"}
                </button>
            </div>
            <Lines {...props} />
        </section>
    );
}

/** Lines without a station still possible, closed until someone wants them. */
function OutOfPlay({ lines, counts, ends }: Omit<ListProps, "name">) {
    const [open, setOpen] = useState(false);
    if (lines.length === 0) return null;
    return (
        <section className="border-t border-border pt-1">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="flex min-h-11 w-full items-center gap-1.5 rounded-md px-1 text-left text-[15px] text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <span className="min-w-0 tabular-nums">
                    Out of play ({lines.length})
                </span>
                <ChevronDown
                    aria-hidden
                    className={cn("size-4 shrink-0", open && "rotate-180")}
                />
            </button>
            {open && (
                <>
                    <p className="px-1 pb-1 text-[13px]">
                        No station of these lines is still possible.
                    </p>
                    {GROUPS.map(([mode, name]) => {
                        const own = lines.filter((x) => x.mode === mode);
                        return own.length > 0 ? (
                            <div key={mode} className="opacity-60 grayscale">
                                <Lines
                                    name={name}
                                    lines={own}
                                    counts={counts}
                                    ends={ends}
                                />
                            </div>
                        ) : null;
                    })}
                </>
            )}
        </section>
    );
}

export function LineView() {
    const { stations, lines, failed, retry } = useLines();
    const shapesFailed = useStore(shownLinesFailed);
    const chosen = useStore(shownLines);
    const ends = useEnds(lines, stations);
    const counts = useStationsPerLine(lines);

    if (!lines) {
        return (
            <div className="flex items-center justify-between gap-2 text-[13px]">
                <p role="status">
                    {failed
                        ? "Could not load the lines."
                        : stations
                          ? "Loading lines…"
                          : "Loading stations…"}
                </p>
                {failed && (
                    <button
                        type="button"
                        className={actionClass}
                        onClick={retry}
                    >
                        Retry
                    </button>
                )}
            </div>
        );
    }

    const [inPlay, out] = _.partition(
        lines,
        (line) => !counts || counts.get(line.id)! > 0,
    );

    return (
        <div className="flex flex-col gap-3">
            <div className="flex min-h-11 items-center justify-between gap-2">
                <p className="text-[13px] text-muted-foreground">
                    Tap a line to show it on the map.
                    {counts && " The number: stations still possible."}
                </p>
                {chosen.length > 0 && (
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0 text-[13px]")}
                        onClick={() => shownLines.set([])}
                    >
                        Clear map
                    </button>
                )}
            </div>
            {shapesFailed && (
                <div className="flex items-center justify-between gap-2 text-[13px]">
                    <p role="status">Some lines could not be drawn.</p>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() =>
                            shownLinesRetry.set(shownLinesRetry.get() + 1)
                        }
                    >
                        Retry
                    </button>
                </div>
            )}
            {lines.length === 0 && (
                <p className="text-[13px]">No lines are known here.</p>
            )}
            {lines.length > 0 && inPlay.length === 0 && (
                <p className="text-[13px]">
                    No line has a station that is still possible.
                </p>
            )}
            {GROUPS.map(([mode, name]) => {
                const own = inPlay.filter((x) => x.mode === mode);
                return own.length > 0 ? (
                    <Group
                        key={mode}
                        name={name}
                        lines={own}
                        counts={counts}
                        ends={ends}
                    />
                ) : null;
            })}
            <OutOfPlay lines={out} counts={counts} ends={ends} />
        </div>
    );
}
