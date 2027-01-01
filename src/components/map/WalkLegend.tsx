import { useStore } from "@nanostores/react";

import { needsBright } from "@/lib/mapStyle";

import { walkOnMap } from "./walkLayer";
import { shadeOf, WALK_LOOK } from "./walkLook";

/** What the colours, stripes and numbers of the search trail mean. */
export const WalkLegend = () => {
    const shown = useStore(walkOnMap);
    const bright = useStore(needsBright);
    if (!shown) return null;
    const look = bright ? WALK_LOOK.dark : WALK_LOOK.light;
    const [now, half, old] = look.core;
    const middle = shadeOf(look.core, 0.4);
    return (
        <div className="jl-walk-legend">
            <span className="flex items-center gap-1.5">
                Now
                <span
                    aria-hidden
                    className="h-1.5 w-[clamp(28px,14vw,68px)] rounded-full"
                    style={{
                        background: `linear-gradient(90deg, ${now}, ${half}, ${old})`,
                    }}
                />
                1 h ago
            </span>
            <span className="flex items-center gap-1.5">
                <svg aria-hidden width="48" height="14" className="shrink-0">
                    <g strokeLinecap="round">
                        <path
                            d="M5 7H43"
                            stroke={shadeOf(look.edge, 0.4)}
                            strokeWidth="7.5"
                        />
                        <path d="M5 7H43" stroke={middle} strokeWidth="5.4" />
                    </g>
                    <path
                        d="M7.400 9.400l3.800-4.800M11 9.400l3.800-4.800M33.200 9.400l3.800-4.800M36.800 9.400l3.800-4.800"
                        stroke={look.stripe}
                        strokeOpacity={look.stripeOpacity}
                        strokeWidth="1.3"
                    />
                    <path
                        d="M5.500 3.300v7.400M42.500 3.300v7.400"
                        stroke={look.stripe}
                        strokeWidth="1.8"
                    />
                    <foreignObject x="15.500" y="1" width="17" height="12">
                        <span
                            className={`jl-walk-chip size-full${bright ? " jl-walk-chip-dark" : ""}`}
                        >
                            <span style={{ fontSize: 8 }}>2×</span>
                        </span>
                    </foreignObject>
                </svg>
                Been there twice
            </span>
        </div>
    );
};
