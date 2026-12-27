import { ChevronDown } from "lucide-react";
import { type ReactNode, useState } from "react";

import { cn } from "@/lib/utils";

/** A row which folds something open. */
export const Disclosure = ({
    label,
    defaultOpen = false,
    className,
    children,
}: {
    label: ReactNode;
    /** Followed until the row is tapped. */
    defaultOpen?: boolean;
    className?: string;
    children: ReactNode;
}) => {
    const [chosen, setChosen] = useState<boolean | null>(null);
    const open = chosen ?? defaultOpen;
    return (
        <div className="flex flex-col gap-2">
            <button
                type="button"
                aria-expanded={open}
                className={cn(
                    "flex min-h-11 items-center justify-between gap-2 text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    className,
                )}
                onClick={() => setChosen(!open)}
            >
                <span className="min-w-0 flex-1 break-words">{label}</span>
                <ChevronDown
                    aria-hidden
                    className={cn("size-4 shrink-0", open && "rotate-180")}
                />
            </button>
            {open && children}
        </div>
    );
};
