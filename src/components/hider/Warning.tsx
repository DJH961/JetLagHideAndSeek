import type { ReactNode } from "react";

import { TriangleAlert } from "@/components/icons";
import { Pair } from "@/components/tabs/parts";

export function Warning({
    children,
    actions,
}: {
    children: ReactNode;
    /** Buttons which help, one or two. */
    actions?: ReactNode;
}) {
    return (
        <div className="flex flex-col gap-1.5 rounded-md border border-destructive bg-card p-2 text-[15px] leading-snug">
            <div className="flex gap-2">
                <TriangleAlert
                    className="mt-0.5 size-4 shrink-0 text-destructive"
                    aria-hidden
                />
                <span className="min-w-0 break-words">{children}</span>
            </div>
            {actions && <Pair>{actions}</Pair>}
        </div>
    );
}
