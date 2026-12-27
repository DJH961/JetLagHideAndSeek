/** The building blocks of the settings, so that every row lines up. */
import { Check } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export const Section = ({
    title,
    children,
}: {
    title: ReactNode;
    children: ReactNode;
}) => (
    <section className="border-b px-4 pb-2 pt-5">
        <h3 className="pb-1 text-[17px] font-semibold">{title}</h3>
        <div className="flex flex-col divide-y">{children}</div>
    </section>
);

const Label = ({ label, hint }: { label: string; hint?: ReactNode }) => (
    <span className="min-w-0 flex-1">
        <span className="block text-[15px]">{label}</span>
        {hint && (
            <span className="block text-[13px] text-muted-foreground">
                {hint}
            </span>
        )}
    </span>
);

export const Row = ({
    label,
    hint,
    children,
}: {
    label: string;
    hint?: ReactNode;
    children: ReactNode;
}) => (
    <div className="flex min-h-14 items-center justify-between gap-3 py-1.5">
        <Label label={label} hint={hint} />
        <div className="flex shrink-0 items-center justify-end gap-2">
            {children}
        </div>
    </div>
);

export const Switch = ({
    label,
    hint,
    checked,
    onChange,
}: {
    label: string;
    hint?: ReactNode;
    checked: boolean;
    onChange: (checked: boolean) => void;
}) => (
    <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="flex min-h-14 w-full items-center justify-between gap-3 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
        <Label label={label} hint={hint} />
        <span
            aria-hidden
            className={cn(
                "flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 transition-colors motion-reduce:transition-none",
                checked ? "border-primary bg-primary" : "border-input bg-muted",
            )}
        >
            <span
                className={cn(
                    "flex size-5 items-center justify-center rounded-full transition-transform motion-reduce:transition-none",
                    checked
                        ? "translate-x-5 bg-primary-foreground text-primary"
                        : "bg-muted-foreground",
                )}
            >
                {checked && <Check className="size-3.5" />}
            </span>
        </span>
    </button>
);
