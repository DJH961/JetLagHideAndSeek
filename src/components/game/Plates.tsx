/** The plates of the show on top of the map: a question, and torn curses. */
import type { CSSProperties, ReactNode } from "react";

import { Check, Clock, type LucideIcon, Skull } from "@/components/icons";
import type { Kind } from "@/lib/kinds";
import { useQuestionStyle } from "@/lib/useQuestionStyle";
import { cn } from "@/lib/utils";

/** The icon of a question on its colour. */
export const KindTile = ({
    kind,
    of,
    Icon,
    done,
    className,
}: {
    kind: Kind;
    /** The key of the question, if it may have a colour of its own. */
    of?: number;
    Icon: LucideIcon;
    /** Stripes, as for all that is over. */
    done?: boolean;
    className?: string;
}) => {
    const { fill, icon } = useQuestionStyle(kind, of);
    return (
        <span
            aria-hidden
            className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-[5px] [&>svg]:size-6",
                done && "jl-done-tile",
                className,
            )}
            style={
                {
                    "--kind": fill,
                    backgroundColor: fill,
                    color: icon,
                } as CSSProperties
            }
        >
            <Icon />
        </span>
    );
};

/** A white plate with the tile at its right end. */
export const AskPlate = ({
    kind,
    of,
    Icon,
    name,
    sub,
    done,
    scheduled,
    pop,
    tile,
    className,
}: {
    kind: Kind;
    /** The key of the question, if it may have a colour of its own. */
    of?: number;
    Icon: LucideIcon;
    name: ReactNode;
    sub?: ReactNode;
    done?: boolean;
    /** Waits for its time: a clock before the time. */
    scheduled?: boolean;
    /** Comes in: the tile first, then the plate out of it. */
    pop?: boolean;
    /** For the size of the tile. */
    tile?: string;
    className?: string;
}) => (
    <span className={cn("flex min-w-0 items-stretch", className)}>
        <span
            className={cn(
                "jl-white flex min-w-0 flex-1 flex-col justify-center rounded-l-[4px] py-px pl-2 pr-1.5",
                done && "jl-done",
                pop && "jl-slide",
            )}
        >
            {name}
            {sub && (
                <span className="flex items-center gap-1 whitespace-nowrap text-[12px] font-semibold leading-[1.15] tabular-nums">
                    {scheduled && (
                        <Clock aria-hidden className="size-3 shrink-0" />
                    )}
                    {done && sub === "Answered" && (
                        <Check
                            aria-hidden
                            className="size-3 shrink-0"
                            strokeWidth={4}
                        />
                    )}
                    {sub}
                </span>
            )}
        </span>
        <KindTile
            kind={kind}
            of={of}
            Icon={Icon}
            done={done}
            className={cn(
                "h-auto rounded-l-none rounded-r-[4px]",
                pop && "jl-turn",
                tile,
            )}
        />
    </span>
);

/** Only the tile, with the time below the icon. */
export const AskBadge = ({
    kind,
    of,
    Icon,
    end,
    done,
    scheduled,
}: {
    kind: Kind;
    /** The key of the question, if it may have a colour of its own. */
    of?: number;
    Icon: LucideIcon;
    end?: string;
    done?: boolean;
    /** A clock instead of the subject. */
    scheduled?: boolean;
}) => (
    <span className="flex h-8 min-w-8 flex-col overflow-hidden rounded-[4px]">
        <KindTile
            kind={kind}
            of={of}
            Icon={scheduled ? Clock : Icon}
            done={done}
            className={cn(
                "h-auto w-full min-w-8 flex-1 rounded-none",
                end ? "[&>svg]:size-4" : "[&>svg]:size-5",
            )}
        />
        {end && (
            <span className="jl-white px-0.5 text-center font-clock text-[12px] leading-[12px]">
                {end}
            </span>
        )}
    </span>
);

/** Torn purple paper with a skull, and how many there are if several. */
export const CurseBadge = ({
    count = 1,
    more,
}: {
    count?: number;
    /** "+2" beside a label with a name. */
    more?: boolean;
}) => (
    <span className="jl-torn-small flex h-8 min-w-8 items-center justify-center gap-0.5 bg-curse px-1.5 font-show text-[13px] leading-none text-curse-foreground">
        {more ? `+${count}` : count > 1 && count}
        {!more && <Skull aria-hidden className="size-5 shrink-0" />}
    </span>
);
