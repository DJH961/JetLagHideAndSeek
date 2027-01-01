/** The flat white name plates of the leaderboard, the same in both themes. */
import { useStore } from "@nanostores/react";
import type { ReactNode } from "react";

import { ChevronDown, ChevronUp } from "@/components/icons";
import { lookOf, looks, PLAYER_COLORS } from "@/lib/portraits";
import { cn } from "@/lib/utils";

import { Portraits } from "./Portrait";

/** What a plate shows of a round: a team, and who was in it. */
export interface Hiders {
    team: string;
    names: string[];
}

/** Without names, such as on one phone only, the team stands for them. */
export const peopleOf = ({ team, names }: Hiders) =>
    names.length ? names : [team];

const mainColor = (all: Parameters<typeof lookOf>[0], name: string) =>
    (PLAYER_COLORS[lookOf(all, name).color] ?? PLAYER_COLORS.blue)[0];

/** Down the edge of a plate: one colour for each hider. */
export const useStrip = (names: string[]) => {
    const all = useStore(looks);
    const part = 100 / names.length;
    const stops = names.map(
        (name, i) => `${mainColor(all, name)} ${i * part}% ${(i + 1) * part}%`,
    );
    return `linear-gradient(${stops.join(", ")})`;
};

export const ordinal = (place: number) => {
    const teen = place % 100 > 10 && place % 100 < 14;
    return (!teen && ["th", "st", "nd", "rd"][place % 10]) || "th";
};

/** Gold, silver, bronze, then slate. */
const BADGES = [
    "linear-gradient(135deg, #d6a02a, #a87408 45%, #c8921c)",
    "linear-gradient(135deg, #8b8f93, #5b5f63 45%, #7a7e82)",
    "linear-gradient(135deg, #bb8655, #8e6038 45%, #a97548)",
];
const SLATE = "#4a5d71";

/** Longer names do not fit upright. */
const UPRIGHT = 8;

export const Plate = ({
    place,
    time,
    of,
    note,
    open,
    onClick,
    className,
}: {
    place: number;
    time: string;
    of: Hiders;
    /** Small, below the time. */
    note?: ReactNode;
    /** Whether what `onClick` folds is open. */
    open?: boolean;
    onClick?: () => void;
    className?: string;
}) => {
    const people = peopleOf(of);
    const strip = useStrip(people);
    const upright = [...of.team].length <= UPRIGHT;
    const Box = onClick ? "button" : "div";
    const Arrow = open ? ChevronUp : ChevronDown;
    return (
        <Box
            {...(onClick && {
                type: "button",
                onClick,
                "aria-expanded": open,
            })}
            className={cn(
                "flex h-[62px] w-full min-w-0 shrink-0 overflow-hidden rounded-[5px] bg-white dark:bg-[#e9eaeb] text-left text-[#1f2e3e]",
                onClick &&
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                className,
            )}
        >
            <span
                className="flex w-[46px] shrink-0 items-center justify-center font-clock text-[31px] leading-none text-white"
                style={{ background: BADGES[place - 1] ?? SLATE }}
            >
                {place}
                <sup className="-top-2 ml-px text-[13px]">{ordinal(place)}</sup>
            </span>
            <span className="flex min-w-0 flex-1 flex-col items-center justify-center px-1.5 leading-none">
                <span className="flex items-center gap-1">
                    <span
                        className={cn(
                            "font-clock",
                            upright && !note ? "text-[32px]" : "text-[26px]",
                        )}
                    >
                        {time}
                    </span>
                    {onClick && (
                        <Arrow
                            aria-hidden
                            className="size-4 shrink-0 text-[#50616f]"
                        />
                    )}
                </span>
                {!upright && (
                    <span className="mt-0.5 max-w-full truncate text-[13px] font-semibold leading-4">
                        {of.team}
                    </span>
                )}
                {note && (
                    <span className="mt-0.5 max-w-full truncate text-xs leading-4">
                        {note}
                    </span>
                )}
            </span>
            {upright && (
                <span className="flex w-[22px] shrink-0 rotate-180 items-center justify-center text-xs font-bold [writing-mode:vertical-rl]">
                    {of.team}
                </span>
            )}
            <span
                aria-hidden
                className="w-[9px] shrink-0"
                style={{ background: strip }}
            />
            <Portraits names={people} className="size-[62px]" />
        </Box>
    );
};

/** Lies still at last, so that it is there with reduced motion as well. */
export const Confetti = ({ name }: { name: string }) => {
    const { color } = lookOf(useStore(looks), name);
    const [main, deep] = PLAYER_COLORS[color] ?? PLAYER_COLORS.blue;
    const colors = [main, deep, `color-mix(in srgb, ${main} 45%, #fff)`];
    return (
        <div
            aria-hidden
            className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
        >
            {Array.from({ length: 46 }, (_, i) => (
                <span
                    key={i}
                    className="flow-confetti absolute w-[9px]"
                    style={{
                        left: `${(i * 37) % 100}%`,
                        top: `${(i * 53) % 92}%`,
                        height: 6 + (i % 3) * 4,
                        background: colors[i % 3],
                        rotate: `${i * 47}deg`,
                        animationDelay: `${(i % 9) * 0.12}s`,
                    }}
                />
            ))}
        </div>
    );
};
