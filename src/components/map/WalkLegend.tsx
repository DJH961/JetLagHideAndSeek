import { useStore } from "@nanostores/react";

import { needsBright } from "@/lib/mapStyle";

import { walkMinutes, walkOnMap } from "./walkLayer";
import { shadeOf, WALK_LOOK } from "./walkLook";

/** A short piece of the line, parted in two or in three. */
const Sample = ({
    look,
    twice = false,
}: {
    look: (typeof WALK_LOOK)["light"];
    twice?: boolean;
}) => (
    <svg aria-hidden width="26" height="9" className="shrink-0">
        <rect width="26" height="9" fill={look.edge[0]} />
        <rect
            x="1.5"
            y="1.5"
            width="23"
            height="6"
            fill={shadeOf(look.core, 0.2)}
        />
        <path
            d={twice ? "M1.5 4.5h23" : "M1.5 3.4h23M1.5 5.6h23"}
            stroke={look.lane}
            strokeWidth={twice ? 1.3 : 1}
        />
    </svg>
);

/** "40 min", "1 h 20". */
const ago = (minutes: number) => {
    const rest = String(minutes % 60).padStart(2, "0");
    return minutes < 60
        ? `${minutes} min`
        : `${Math.floor(minutes / 60)} h${rest === "00" ? "" : ` ${rest}`}`;
};

/** What the colours and the parted lines of the search trail mean. */
export const WalkLegend = () => {
    const shown = useStore(walkOnMap);
    const minutes = useStore(walkMinutes);
    const bright = useStore(needsBright);
    if (!shown) return null;
    const look = bright ? WALK_LOOK.dark : WALK_LOOK.light;
    const [now, half, old] = look.core;
    return (
        <div className="jl-walk-legend">
            <span className="flex items-center gap-1.5">
                Now
                <span
                    aria-hidden
                    className="h-[5px] w-[clamp(28px,14vw,68px)] rounded-[1px]"
                    style={{
                        background: `linear-gradient(90deg, ${now}, ${half}, ${old})`,
                    }}
                />
                {ago(minutes)} ago
            </span>
            <span className="flex items-center gap-1.5">
                <Sample look={look} twice />
                2×
                <Sample look={look} />
                3×
            </span>
        </div>
    );
};
