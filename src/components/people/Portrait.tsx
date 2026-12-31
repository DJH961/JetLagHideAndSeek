import { useStore } from "@nanostores/react";

import { lookOf, looks, PLAYER_COLORS } from "@/lib/portraits";
import { cn } from "@/lib/utils";

/** The player's picture on their colour, or a figure without one. */
export const Portrait = ({
    name,
    className,
}: {
    name: string;
    className?: string;
}) => {
    const look = lookOf(useStore(looks), name);
    const [from, to] = PLAYER_COLORS[look.color] ?? PLAYER_COLORS.blue;
    return (
        <span
            aria-hidden
            className={cn("block shrink-0 overflow-hidden rounded", className)}
            style={{ background: `linear-gradient(${from}, ${to})` }}
        >
            {look.picture ? (
                <img
                    src={look.picture}
                    alt=""
                    className="size-full object-cover"
                />
            ) : (
                <svg viewBox="0 0 100 100" className="size-full" fill="#fff">
                    <circle cx="50" cy="40" r="19" />
                    <path d="M14 104c0-28 14-38 36-38s36 10 36 38z" />
                </svg>
            )}
        </span>
    );
};
