import { Users } from "lucide-react";

import { panel } from "@/lib/appearance";
import { cn } from "@/lib/utils";

/** Opens the room and sharing panel, which has no tab of its own. */
export const ShareButton = ({ className }: { className?: string }) => (
    <button
        type="button"
        aria-label="Room and sharing"
        onClick={() => panel.set("share")}
        className={cn(
            "flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-input bg-card px-3 text-[13px] font-semibold text-card-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            className,
        )}
    >
        <Users className="size-4" aria-hidden />
        Room
    </button>
);
