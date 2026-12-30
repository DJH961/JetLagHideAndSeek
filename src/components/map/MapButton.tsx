/** The buttons in the corner of the map: all of one size, in joined groups. */
import type { LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

export const MapButton = ({
    icon: Icon,
    label,
    text,
    spin,
    on,
    className,
    children,
    ...props
}: Omit<ComponentProps<"button">, "type"> & {
    icon: LucideIcon;
    /** What it does, for screen readers. */
    label: string;
    /** One short word below the icon. */
    text?: string;
    spin?: boolean;
    /** Filled, as a chosen one in the tabs. */
    on?: boolean;
}) => (
    <button
        type="button"
        aria-label={label}
        className={cn(
            "jl-map-button relative flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
            on
                ? "bg-primary font-semibold text-primary-foreground"
                : "text-foreground hover:bg-accent",
            className,
        )}
        {...props}
    >
        <Icon
            aria-hidden
            className={cn(
                "size-5 shrink-0",
                spin && "animate-spin motion-reduce:animate-none",
            )}
        />
        {text && (
            <span className="text-[length:min(0.75rem,13px)] leading-tight tracking-tight tabular-nums">
                {text}
            </span>
        )}
        {children}
    </button>
);

export const MapButtons = ({ children }: { children: ReactNode }) => (
    <div className="jl-map-buttons rounded-md border border-input bg-card shadow-md">
        {children}
    </div>
);
