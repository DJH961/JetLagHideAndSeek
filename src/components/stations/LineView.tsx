/**
 * The lines of the game area, each to be switched on and off on the map. Those
 * without a station still possible are folded away below.
 */
import { useStore } from "@nanostores/react";
import _ from "lodash";
import { useState } from "react";

import { actionClass } from "@/components/hider/styles";
import { Check } from "@/components/icons";
import { LineBadge } from "@/components/LineBadge";
import {
    shownLines,
    shownLinesFailed,
    shownLinesRetry,
    switched,
} from "@/components/map/lineOverlay";
import { Heading, Row, Rows, SwitchRow } from "@/components/tabs/parts";
import { cn } from "@/lib/utils";
import type { Line, LineMode } from "@/maps/lines";

import { useData } from "./stationData";
import { isLong, LineLead, lineTitle, MODE_NAMES } from "./StationRows";

const MODES: LineMode[] = ["train", "tram", "bus", "funicular", "ferry"];

const flip = (ids: string[], on: boolean) =>
    shownLines.set(switched(shownLines.get(), ids, on));

/** Buses, being many, as a grid of numbers. */
const Buses = ({ lines }: { lines: Line[] }) => {
    const chosen = useStore(shownLines);
    const { counts } = useData();
    return (
        <div className="mx-2 grid grid-cols-4 gap-1">
            {lines.map((line) => {
                const on = chosen.includes(line.id);
                const left = counts?.get(line.id);
                return (
                    <button
                        key={line.id}
                        type="button"
                        aria-pressed={on}
                        aria-label={`Bus ${line.ref}${left === undefined ? "" : `, ${left} still possible`}`}
                        className={cn(
                            "flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-md border px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            // Names in place of a number need the room
                            line.ref.length > 7 && "col-span-2",
                            line.ref.length > 16 && "col-span-4",
                            on
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-input bg-card hover:bg-accent",
                        )}
                        onClick={() => flip([line.id], !on)}
                    >
                        {on && (
                            <Check aria-hidden className="size-4 shrink-0" />
                        )}
                        <LineBadge line={line} stacked />
                        {!!left && (
                            <span
                                className={cn(
                                    "text-xs tabular-nums",
                                    !on && "text-muted-foreground",
                                )}
                            >
                                {left}
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
};

/** Trains and trams say where they go. */
const Rail = ({ lines }: { lines: Line[] }) => {
    const chosen = useStore(shownLines);
    const { counts, ends } = useData();
    return (
        <Rows>
            {lines.map((line) => {
                const left = counts?.get(line.id);
                const way = ends.get(line.id);
                const name = lineTitle(line);
                return (
                    <SwitchRow
                        key={line.id}
                        lead={<LineLead line={line} />}
                        strong
                        title={
                            <>
                                <span className="sr-only">{name}, </span>
                                {isLong(line) && way
                                    ? `${line.ref}, ${way}`
                                    : way || name}
                            </>
                        }
                        hint={
                            left === undefined ? undefined : `${left} possible`
                        }
                        checked={chosen.includes(line.id)}
                        onChange={(on) => flip([line.id], on)}
                    />
                );
            })}
        </Rows>
    );
};

const Lines = ({ lines }: { lines: Line[] }) =>
    lines[0].mode === "bus" ? <Buses lines={lines} /> : <Rail lines={lines} />;

const Group = ({ mode, lines }: { mode: LineMode; lines: Line[] }) => {
    const chosen = useStore(shownLines);
    const ids = lines.map((x) => x.id);
    const all = ids.every((id) => chosen.includes(id));
    return (
        <>
            <Heading
                right={
                    <button
                        type="button"
                        className={cn(actionClass, "-mr-2 text-[13px]")}
                        onClick={() => flip(ids, !all)}
                    >
                        {all ? "Hide all" : "Show all"}
                        <span className="sr-only"> {MODE_NAMES[mode][1]}</span>
                    </button>
                }
            >
                {MODE_NAMES[mode][1]}, {lines.length}
            </Heading>
            <Lines lines={lines} />
        </>
    );
};

/** Lines without a station still possible, closed until someone wants them. */
const OutOfPlay = ({ lines }: { lines: Line[] }) => {
    const [open, setOpen] = useState(false);
    if (lines.length === 0) return null;
    return (
        <>
            <Rows>
                <Row
                    strong
                    title={`Out of play, ${lines.length}`}
                    hint="No station of these lines is still possible"
                    arrow={open ? "up" : "down"}
                    onClick={() => setOpen(!open)}
                />
            </Rows>
            {open &&
                MODES.map((mode) => {
                    const own = lines.filter((x) => x.mode === mode);
                    return (
                        own.length > 0 && (
                            <div key={mode} className="opacity-60 grayscale">
                                <Lines lines={own} />
                            </div>
                        )
                    );
                })}
        </>
    );
};

/** While the lines are loaded, or when that went wrong. */
export const LinesMissing = () => {
    const { places, failed, retry } = useData();
    return (
        <div className="flex items-center justify-between gap-2 pl-4 pr-2 text-[13px]">
            <p role="status" className={cn(failed && "text-destructive")}>
                {failed
                    ? `Could not load the ${places ? "lines" : "stations"}.`
                    : places
                      ? "Loading lines…"
                      : "Loading stations…"}
            </p>
            {failed && (
                <button type="button" className={actionClass} onClick={retry}>
                    Retry
                </button>
            )}
        </div>
    );
};

export const LineView = () => {
    const { lines, counts } = useData();
    const shapesFailed = useStore(shownLinesFailed);
    const chosen = useStore(shownLines);

    if (!lines) return <LinesMissing />;

    const [inPlay, out] = _.partition(
        lines,
        (line) => !counts || counts.get(line.id)! > 0,
    );

    return (
        <>
            <div className="flex min-h-11 items-center justify-between gap-2 pl-4 pr-2">
                <p className="text-[13px] text-muted-foreground">
                    Tap a line to show it on the map.
                    {counts &&
                        inPlay.some((x) => x.mode === "bus") &&
                        " The number at a bus: stations still possible."}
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
                <div className="flex items-center justify-between gap-2 pl-4 pr-2 text-[13px]">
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
                <p className="px-4 text-[13px]">No lines are known here.</p>
            )}
            {lines.length > 0 && inPlay.length === 0 && (
                <p className="px-4 text-[13px]">
                    No line has a station that is still possible.
                </p>
            )}
            {MODES.map((mode) => {
                const own = inPlay.filter((x) => x.mode === mode);
                return (
                    own.length > 0 && (
                        <Group key={mode} mode={mode} lines={own} />
                    )
                );
            })}
            <OutOfPlay lines={out} />
        </>
    );
};
