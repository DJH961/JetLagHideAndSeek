/** People in lists: their picture, or letters on their colour. */
import { Portrait } from "@/components/people/Portrait";
import { cn } from "@/lib/utils";

export const PlayerMarker = ({
    name,
    role = "seeker",
    old,
    text,
    className,
}: {
    name?: string;
    role?: "seeker" | "hider";
    /** An old location, or none. */
    old?: boolean;
    /** In place of a person. */
    text?: string;
    className?: string;
}) => {
    const look = cn(
        "m-0.5 size-8 rounded-md border-2",
        role === "seeker"
            ? "border-white shadow-[0_0_0_2px_#14202b]"
            : "border-[#14202b] shadow-[0_0_0_1px_hsl(var(--input))]",
        old && "border-dashed opacity-60",
        className,
    );
    return text === undefined ? (
        <Portrait name={name || "?"} className={look} />
    ) : (
        <span
            aria-hidden
            className={cn(
                "inline-flex shrink-0 items-center justify-center bg-[#1f2e3e] text-xs font-semibold leading-none tracking-tight tabular-nums text-white",
                look,
            )}
        >
            {text}
        </span>
    );
};

/** Those who are together: the first ones, then "+5". Names go beside it. */
export const PlayerMarkers = ({
    names,
    role,
    old,
    max = 3,
    className,
}: {
    names: string[];
    role?: "seeker" | "hider";
    old?: boolean;
    /** Markers at most, "+5" included. */
    max?: number;
    className?: string;
}) => {
    const shown =
        names.length > max ? names.slice(0, Math.max(0, max - 1)) : names;
    const more = names.length - shown.length;
    // Close together, but never over the letters of the one before
    const overlap = old ? "" : "[&:not(:first-child)]:ml-0";
    return (
        <span
            aria-hidden
            className={cn("flex shrink-0 items-center", className)}
        >
            {shown.map((name, i) => (
                <PlayerMarker
                    key={i}
                    {...{ name, role, old }}
                    className={overlap}
                />
            ))}
            {more > 0 && (
                <PlayerMarker
                    text={shown.length ? `+${more}` : `${more}`}
                    {...{ role, old }}
                    className={overlap}
                />
            )}
        </span>
    );
};
