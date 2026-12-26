import {
    Blend,
    type LucideIcon,
    Radar,
    Ruler,
    Thermometer,
    Waypoints,
} from "lucide-react";
import { useId } from "react";

import type { Question } from "@/maps/schema";

export const TYPE_ICONS: Record<Question["id"], LucideIcon> = {
    radius: Radar,
    thermometer: Thermometer,
    tentacles: Waypoints,
    matching: Blend,
    measuring: Ruler,
};

export const TypeIcon = ({
    type,
    className = "size-7",
}: {
    type: Question["id"];
    className?: string;
}) => {
    const Icon = TYPE_ICONS[type];
    return <Icon aria-hidden className={`shrink-0 ${className}`} />;
};

const ARMS = [
    [6, 8],
    [30, 4],
    [52, 14],
    [48, 40],
    [20, 44],
];

/**
 * The drawing which makes each type recognisable without colour, in the
 * current text colour. Measuring is a ruler along the top edge of its
 * positioned parent; the others are boxes to place beside the text.
 */
export const BandDrawing = ({ type }: { type: Question["id"] }) => {
    const id = useId();

    if (type === "measuring") {
        return (
            <svg
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 h-2 w-full opacity-20"
            >
                <defs>
                    <pattern
                        id={id}
                        width="30"
                        height="8"
                        patternUnits="userSpaceOnUse"
                    >
                        <path
                            d="M1 0V8M7 0V4M13 0V4M19 0V4M25 0V4"
                            stroke="currentColor"
                            strokeWidth="1.5"
                        />
                    </pattern>
                </defs>
                <rect width="100%" height="8" fill={`url(#${id})`} />
            </svg>
        );
    }

    return (
        <svg
            aria-hidden
            viewBox="0 0 56 48"
            className="pointer-events-none hidden h-10 w-12 shrink-0 opacity-20 min-[360px]:block"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
        >
            {type === "radius" &&
                [6, 14, 22].map((r) => (
                    <circle key={r} cx="28" cy="24" r={r} />
                ))}
            {type === "thermometer" && (
                <path d="M20 2V46M20 4H38M20 11H29M20 18H29M20 25H38M20 32H29M20 39H29M20 46H38" />
            )}
            {type === "tentacles" &&
                ARMS.map(([x, y]) => (
                    <g key={`${x}-${y}`}>
                        <path d={`M28 24L${x} ${y}`} />
                        <circle cx={x} cy={y} r="3" fill="currentColor" />
                    </g>
                ))}
            {type === "matching" && (
                <>
                    <circle cx="21" cy="24" r="16" />
                    <circle cx="35" cy="24" r="16" />
                </>
            )}
        </svg>
    );
};
