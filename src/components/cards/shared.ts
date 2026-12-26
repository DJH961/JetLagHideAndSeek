import { useStore } from "@nanostores/react";

import { defaultUnit } from "@/lib/context";
import { type Edition, edition, EDITIONS } from "@/lib/edition";
import { mapOverlays } from "@/lib/mapOverlays";

/** The edition chosen, or the one matching the unit setting until then. */
export const useEdition = (): Edition => {
    const chosen = useStore(edition);
    const unit = useStore(defaultUnit);
    return chosen ?? (unit === "miles" ? "imperial" : "metric");
};

/** Unit for distances which belong to no question setting. */
export const useDisplayUnit = () => {
    const chosen = useStore(edition);
    const unit = useStore(defaultUnit);
    return chosen ? EDITIONS[chosen].defaultUnit : unit;
};

/** Whether this question's answer areas are drawn on the map right now. */
export const useOnMap = (questionKey: number) =>
    !!useStore(mapOverlays).answers?.some((x) =>
        x.id.startsWith(`${questionKey}:`),
    );

export const BUTTON =
    "inline-flex min-h-11 items-center justify-center gap-1 rounded-md border border-input bg-card px-2 text-[13px] text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";
export const BUTTON_SELECTED =
    "border-primary bg-primary font-semibold text-primary-foreground hover:bg-primary";
export const FIELD =
    "min-h-11 rounded-md border border-input bg-card px-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
