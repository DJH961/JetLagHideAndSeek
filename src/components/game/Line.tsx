/**
 * The one look of everything that is said on top of the map: a sign in a tile,
 * what it is, one line of detail, and what can be done about it.
 */
import { useStore } from "@nanostores/react";
import type { ReactNode } from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { ChevronRight, type LucideIcon } from "@/components/icons";
import { topFresh, type TopTone } from "@/lib/topItems";
import { cn } from "@/lib/utils";

export const TONES: Record<TopTone, string> = {
    ask: "bg-primary text-primary-foreground",
    warn: "bg-destructive text-destructive-foreground",
    curse: "bg-curse text-curse-foreground",
};

export const IconTile = ({
    Icon,
    tone,
    className,
}: {
    Icon: LucideIcon;
    tone?: TopTone;
    className?: string;
}) => (
    <span
        aria-hidden
        className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-[5px] [&>svg]:size-5",
            tone ? TONES[tone] : "bg-secondary text-secondary-foreground",
            className,
        )}
    >
        <Icon />
    </span>
);

/** For the button at the end of a line; `lineMain` for the thing to do. */
export const lineAction = cn(actionClass, "shrink-0 text-[13px]");
export const lineMain = cn(primaryClass, "shrink-0 text-[13px]");

export const Line = ({
    id,
    Icon,
    tone,
    title,
    detail,
    end,
    onTap,
    action,
    children,
}: {
    /** That of its `Top`, to say that it is new. */
    id?: string;
    Icon: LucideIcon;
    tone?: TopTone;
    title: ReactNode;
    detail?: ReactNode;
    /** A time or a few words at the right. */
    end?: ReactNode;
    /** Makes the words a button. */
    onTap?: () => void;
    /** One button at the right. */
    action?: ReactNode;
    /** Two buttons, side by side below the words; the main one last. */
    children?: ReactNode;
}) => {
    const fresh = useStore(topFresh);
    const words = (
        <>
            <IconTile Icon={Icon} tone={tone} />
            <span className="min-w-0 flex-1 break-words leading-tight">
                <span className="block text-[15px] font-semibold tabular-nums">
                    {title}
                    {id && fresh.includes(id) && (
                        <span className="ml-1.5 inline-block rounded bg-ring px-1 align-[1px] text-[11px] font-bold leading-4 text-background">
                            New
                        </span>
                    )}
                </span>
                {detail && (
                    <span className="mt-0.5 block text-[13px] tabular-nums text-muted-foreground">
                        {detail}
                    </span>
                )}
            </span>
            {end && (
                <span className="shrink-0 text-[15px] font-semibold tabular-nums">
                    {end}
                </span>
            )}
        </>
    );
    return (
        <div className="flex flex-col gap-2 px-3 py-2">
            <div className="flex items-center gap-3">
                {onTap ? (
                    <button
                        type="button"
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={onTap}
                    >
                        {words}
                        {!action && (
                            <ChevronRight
                                aria-hidden
                                className="size-4 shrink-0 text-muted-foreground"
                            />
                        )}
                    </button>
                ) : (
                    <div className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
                        {words}
                    </div>
                )}
                {action}
            </div>
            {children && (
                <div className="grid grid-cols-2 gap-2 pb-1">{children}</div>
            )}
        </div>
    );
};
