/** A ruled row with a choice at its end, or below its text where it is narrow. */
import type { ReactNode } from "react";

import { Segmented } from "@/components/ui/segmented";

export const ChoiceRow = <T extends string>({
    title,
    hint,
    ...choice
}: {
    title: string;
    hint?: ReactNode;
    value: T | null;
    options: { value: T; label: string }[];
    onChange: (value: T) => void;
}) => (
    <div className="flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5">
        <span className="min-w-0 flex-[999_1_9rem] leading-tight">
            <span className="block break-words text-[15px]">{title}</span>
            {hint && (
                <span className="mt-0.5 block break-words text-[13px] text-muted-foreground">
                    {hint}
                </span>
            )}
        </span>
        <Segmented label={title} {...choice} className="flex-auto" />
    </div>
);
