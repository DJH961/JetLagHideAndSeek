import { ChevronDown } from "lucide-react";
import { type ReactNode, useState } from "react";

import { cn } from "@/lib/utils";

export interface Fold {
    id: string;
    label: string;
    content: ReactNode;
}

/** Folding buttons side by side; what one opens comes below the row. */
export const Folds = ({
    items,
    defaultOpen = null,
}: {
    items: (Fold | false | null)[];
    /** Followed until a button is tapped. */
    defaultOpen?: string | null;
}) => {
    const [chosen, setChosen] = useState<string | null | undefined>(undefined);
    const shown = items.filter((item): item is Fold => !!item);
    const open = shown.find(
        (item) => item.id === (chosen === undefined ? defaultOpen : chosen),
    );
    if (shown.length === 0) return null;
    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
                {shown.map((item) => (
                    <button
                        key={item.id}
                        type="button"
                        aria-expanded={item === open}
                        className={cn(
                            "flex min-h-11 max-w-full flex-auto items-center justify-center gap-1 rounded-md border border-input px-2 text-[13px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            item === open && "bg-accent font-semibold",
                        )}
                        onClick={() =>
                            setChosen(item === open ? null : item.id)
                        }
                    >
                        <span className="min-w-0 break-words">
                            {item.label}
                        </span>
                        <ChevronDown
                            aria-hidden
                            className={cn(
                                "size-4 shrink-0",
                                item === open && "rotate-180",
                            )}
                        />
                    </button>
                ))}
            </div>
            {open?.content}
        </div>
    );
};
