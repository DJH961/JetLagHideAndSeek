import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/** A row of buttons of which one is chosen. */
export const Segmented = <T extends string>({
    label,
    value,
    options,
    onChange,
    className,
}: {
    label: string;
    value: T | null;
    options: {
        value: T;
        label: string;
        icon?: LucideIcon;
        disabled?: boolean;
    }[];
    onChange: (value: T) => void;
    className?: string;
}) => (
    <div
        role="group"
        aria-label={label}
        className={cn(
            "flex gap-0.5 rounded-md border border-input bg-card p-0.5",
            className,
        )}
    >
        {options.map(({ value: option, label: text, icon: Icon, disabled }) => (
            <button
                key={option}
                type="button"
                aria-pressed={option === value}
                disabled={disabled}
                onClick={() => onChange(option)}
                className={cn(
                    "flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded px-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                    option === value
                        ? "bg-primary font-semibold text-primary-foreground"
                        : "text-foreground hover:bg-accent",
                )}
            >
                {Icon && <Icon className="size-4 shrink-0" aria-hidden />}
                {text}
            </button>
        ))}
    </div>
);
