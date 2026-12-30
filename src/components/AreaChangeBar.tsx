/** At the top of the map: the area which is on its way, or did not come. */
import { useStore } from "@nanostores/react";
import { LoaderCircle, TriangleAlert, X } from "lucide-react";

import { actionClass } from "@/components/hider/styles";
import {
    areaChange,
    areaTitle,
    dropAreaChange,
    retryAreaChange,
} from "@/lib/areaChange";
import { readGameArea } from "@/lib/share/mapState";

export const AreaChangeBar = () => {
    const change = useStore(areaChange);
    if (!change) return null;
    const failed = change.state === "failed";
    const Icon = failed ? TriangleAlert : LoaderCircle;
    return (
        <section
            role="status"
            data-area-change
            className="pointer-events-auto flex min-h-[52px] w-[calc(100%-3.5rem)] flex-wrap items-center gap-x-2 self-start rounded-md border border-input bg-card py-1 pl-3 pr-1 text-card-foreground shadow-md"
        >
            <Icon
                aria-hidden
                className={`size-5 shrink-0 ${failed ? "text-destructive" : "animate-spin motion-reduce:animate-none"}`}
            />
            <p className="min-w-0 flex-[1_1_7rem] break-words leading-tight">
                <span className="block text-[15px] font-semibold">
                    {failed
                        ? `Could not load ${change.name}`
                        : `Loading ${change.name}…`}
                </span>
                <span className="block text-[13px] text-muted-foreground">
                    {areaTitle(readGameArea())} stays
                    {failed ? "." : " until it is here."}
                </span>
            </p>
            {failed && (
                <button
                    type="button"
                    className={`${actionClass} shrink-0`}
                    onClick={retryAreaChange}
                >
                    Try again
                </button>
            )}
            <button
                type="button"
                aria-label={failed ? "Close" : `Do not load ${change.name}`}
                className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={dropAreaChange}
            >
                <X className="size-5" aria-hidden />
            </button>
        </section>
    );
};
