import { useStore } from "@nanostores/react";

import {
    initials,
    initialsOf,
    lookOf,
    looks,
    PLAYER_COLORS,
} from "@/lib/portraits";
import { cn } from "@/lib/utils";

/** By the number of letters, so that they fill the square. */
const SIZES = [64, 64, 45, 33];

/** White with a dark edge, as white alone cannot be read on yellow. */
const Letters = ({ text }: { text: string }) => {
    const size = SIZES[Math.min([...text].length, 3)];
    return (
        <svg viewBox="0 0 100 100" className="size-full">
            <text
                x="50"
                y={50 + size * 0.36}
                textAnchor="middle"
                className="font-show"
                fill="#fff"
                stroke="#1f2e3e"
                strokeWidth={size * 0.2}
                strokeLinejoin="round"
                style={{
                    fontSize: size,
                    textTransform: "none",
                    letterSpacing: 0,
                    paintOrder: "stroke",
                }}
            >
                {text}
            </text>
        </svg>
    );
};

/** The player's picture on their colour, or large letters of the name. */
export const Portrait = ({
    name,
    className,
}: {
    name: string;
    className?: string;
}) => {
    const all = useStore(looks);
    const known = useStore(initials)[name];
    const look = lookOf(all, name);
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
                <Letters
                    text={
                        known ?? initialsOf([...Object.keys(all), name])[name]
                    }
                />
            )}
        </span>
    );
};

/** Several in one square: two halves, then a grid, "+3" for the rest. */
export const Portraits = ({
    names,
    className,
}: {
    names: string[];
    className?: string;
}) => {
    const columns = names.length < 2 ? 1 : names.length < 5 ? 2 : 3;
    const most = columns * columns;
    const shown =
        names.length > most ? names.slice(0, most - 1) : names.slice();
    return (
        <span
            aria-hidden
            className={cn("grid shrink-0 overflow-hidden", className)}
            style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}
        >
            {shown.map((name, i) => (
                <Portrait
                    key={i}
                    name={name}
                    className="size-full min-h-0 rounded-none"
                />
            ))}
            {shown.length < names.length && (
                <span className="flex items-center justify-center bg-[#1f2e3e] font-clock text-white">
                    +{names.length - shown.length}
                </span>
            )}
        </span>
    );
};
