import { useStore } from "@nanostores/react";

import { showColourWords } from "@/lib/appearance";
import { colourName } from "@/lib/colourName";
import { cn } from "@/lib/utils";
import type { Line } from "@/maps/lines";

/** The line's number in its own colour, with the colour in words if wanted. */
export function LineBadge({
    line,
    among,
    stacked,
}: {
    line: Pick<Line, "ref" | "color">;
    /** Colours of the lines beside it, to word them differently. */
    among?: (string | undefined)[];
    /** The word below, where there is no room beside. */
    stacked?: boolean;
}) {
    const words = useStore(showColourWords);
    const word = words ? colourName(line.color, among) : null;
    const [r, g, b] = [1, 3, 5].map((i) =>
        parseInt((line.color ?? "#1b2633").slice(i, i + 2), 16),
    );
    const badge = (
        <span
            className="min-w-9 shrink-0 rounded-sm border border-border px-1.5 text-center text-[13px] font-bold tabular-nums"
            style={{
                backgroundColor: `rgb(${r} ${g} ${b})`,
                color:
                    r * 0.299 + g * 0.587 + b * 0.114 > 140
                        ? "#111111"
                        : "#ffffff",
            }}
        >
            {line.ref}
        </span>
    );
    if (!word) return badge;
    return (
        <span
            className={cn(
                "inline-flex min-w-0 items-center",
                stacked ? "flex-col" : "gap-1",
            )}
        >
            {badge}
            <span className="text-center text-[11px] font-normal leading-tight">
                {word}
            </span>
        </span>
    );
}
