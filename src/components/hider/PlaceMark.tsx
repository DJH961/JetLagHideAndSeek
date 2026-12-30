import { GLYPHS } from "@/components/map/glyphs";
import type { HiderBasis } from "@/lib/hider";
import { cn } from "@/lib/utils";

/** The marker of the hider's station or spot, as on the map. */
export const PlaceMark = ({
    of,
    className = "size-7",
}: {
    of: HiderBasis;
    className?: string;
}) => (
    <span
        aria-hidden
        className={cn(
            "flex shrink-0 items-center justify-center border-2 border-[#14202b] bg-white text-[#14202b] shadow-[0_0_0_1.5px_#fff]",
            of === "spot" ? "rounded-full" : "rounded-[5px]",
            className,
        )}
    >
        <svg
            viewBox="0 0 24 24"
            className="size-[70%]"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            dangerouslySetInnerHTML={{
                __html: GLYPHS[of === "spot" ? "person" : "station"],
            }}
        />
    </span>
);
