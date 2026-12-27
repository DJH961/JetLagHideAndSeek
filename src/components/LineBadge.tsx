import type { Line } from "@/maps/lines";

/** The line's number in its own colour. */
export function LineBadge({ line }: { line: Pick<Line, "ref" | "color"> }) {
    const [r, g, b] = [1, 3, 5].map((i) =>
        parseInt((line.color ?? "#1b2633").slice(i, i + 2), 16),
    );
    return (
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
}
