/** People as they are on the map, a little smaller. */
import { initialsOf } from "@/lib/seekersOnMap";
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
    /** In place of the initials. */
    text?: string;
    className?: string;
}) => (
    <span
        aria-hidden
        className={cn(
            "m-0.5 inline-flex shrink-0 items-center justify-center rounded-full border-[3px] text-xs font-semibold leading-none tracking-tight tabular-nums",
            role === "seeker"
                ? "size-7 border-white bg-sign text-white shadow-[0_0_0_2px_#14202b]"
                : "size-[26px] border-[#14202b] bg-white text-[#14202b] shadow-[0_0_0_1px_hsl(var(--input))]",
            old && "border-dashed opacity-50",
            className,
        )}
    >
        {text ?? initialsOf(name ?? "")}
    </span>
);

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
    // Dashed ones would be hard to read over each other
    const overlap = old ? "" : "[&:not(:first-child)]:-ml-2";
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
