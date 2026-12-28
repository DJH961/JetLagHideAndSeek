/** The lines of the game area, each to be switched on and off on the map. */
import { useStore } from "@nanostores/react";
import { Check } from "lucide-react";

import { actionClass } from "@/components/hider/styles";
import { useLines } from "@/components/hider/useLines";
import { LineBadge } from "@/components/LineBadge";
import {
    shownLines,
    shownLinesFailed,
    shownLinesRetry,
    switched,
} from "@/components/map/lineOverlay";
import { cn } from "@/lib/utils";
import type { Line, LineMode } from "@/maps/lines";

const GROUPS: [LineMode, string][] = [
    ["tram", "Tram"],
    ["train", "Train"],
    ["bus", "Bus"],
];

function Group({ name, lines }: { name: string; lines: Line[] }) {
    const chosen = useStore(shownLines);
    const ids = lines.map((x) => x.id);
    const all = ids.every((id) => chosen.includes(id));
    return (
        <section className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
                <h4 className="text-[15px] font-semibold">{name}</h4>
                <button
                    type="button"
                    className={cn(actionClass, "text-[13px]")}
                    onClick={() =>
                        shownLines.set(switched(shownLines.get(), ids, !all))
                    }
                >
                    {all ? "All off" : "All on"}
                </button>
            </div>
            <div className="grid grid-cols-4 gap-1">
                {lines.map((line) => {
                    const on = chosen.includes(line.id);
                    return (
                        <button
                            key={line.id}
                            type="button"
                            aria-pressed={on}
                            aria-label={`${name} ${line.ref}`}
                            className={cn(
                                "flex min-h-11 min-w-0 items-center justify-center gap-0.5 rounded-md border-2 border-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                // Names in place of a number need the room
                                line.ref.length > 7 && "col-span-2",
                                line.ref.length > 16 && "col-span-4",
                                on && "border-foreground bg-accent",
                            )}
                            onClick={() =>
                                shownLines.set(
                                    switched(shownLines.get(), [line.id], !on),
                                )
                            }
                        >
                            {on && <Check aria-hidden className="size-4" />}
                            <LineBadge line={line} stacked />
                        </button>
                    );
                })}
            </div>
        </section>
    );
}

export function LineView() {
    const { stations, lines, failed, retry } = useLines();
    const shapesFailed = useStore(shownLinesFailed);
    const chosen = useStore(shownLines);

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

    return (
        <div className="flex flex-col gap-3">
            <div className="flex min-h-11 items-center justify-between gap-2">
                <p className="text-[13px] text-muted-foreground">
                    Tap a line here to show it, or on the map to see which it
                    is.
                </p>
                {chosen.length > 0 && (
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0 text-[13px]")}
                        onClick={() => shownLines.set([])}
                    >
                        Hide all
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
            {GROUPS.map(([mode, name]) => {
                const own = lines.filter((x) => x.mode === mode);
                return own.length > 0 ? (
                    <Group key={mode} name={name} lines={own} />
                ) : null;
            })}
        </div>
    );
}
