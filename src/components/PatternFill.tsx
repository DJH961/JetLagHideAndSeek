import { useId } from "react";

import { PATTERN_SVG } from "@/lib/patterns";
import type { Pattern } from "@/lib/questionStyle";
import { cn } from "@/lib/utils";

/** Covers its positioned parent with a pattern; nothing for "solid". */
export const PatternFill = ({
    pattern,
    ink,
    opacity = 0.18,
    className,
}: {
    pattern: Pattern;
    ink: string;
    opacity?: number;
    className?: string;
}) => {
    const id = useId();
    if (pattern === "solid") return null;
    const { size, body } = PATTERN_SVG[pattern](ink);

    return (
        <svg
            aria-hidden
            className={cn(
                "pointer-events-none absolute inset-0 h-full w-full",
                className,
            )}
            style={{ opacity }}
        >
            <defs>
                <pattern
                    id={id}
                    width={size}
                    height={size}
                    patternUnits="userSpaceOnUse"
                    dangerouslySetInnerHTML={{ __html: body }}
                />
            </defs>
            <rect width="100%" height="100%" fill={`url(#${id})`} />
        </svg>
    );
};
