/** What the map shows of the stations, one tap each: here and on the map. */
import { useStore } from "@nanostores/react";

import {
    selectedStation,
    showOtherStations,
} from "@/components/hider/stationsController";
import {
    Blend,
    CircleDot,
    CircleSlash,
    Grip,
    type LucideIcon,
    Route,
} from "@/components/icons";
import { shownLines } from "@/components/map/lineOverlay";
import { displayHidingZones, displayHidingZonesStyle } from "@/lib/context";
import { hider } from "@/lib/hider";
import { openPage } from "@/lib/panelPages";
import { cn } from "@/lib/utils";

type View = "zones" | "no-overlap" | "stations" | "no-display";

export const VIEWS: { value: View; label: string; icon: LucideIcon }[] = [
    { value: "zones", label: "Zones", icon: CircleDot },
    { value: "no-overlap", label: "Merged", icon: Blend },
    { value: "stations", label: "Points", icon: Grip },
    { value: "no-display", label: "None", icon: CircleSlash },
];

export const useStationView = () => {
    const on = useStore(displayHidingZones);
    const style = useStore(displayHidingZonesStyle);
    const others = useStore(showOtherStations);
    const { enabled, station } = useStore(hider);
    // At their station hiders see no others, unless they want to
    const alone = enabled && !!station;
    const view: View = !on || (alone && !others) ? "no-display" : style;
    const choose = (next: View) => {
        selectedStation.set("");
        const none = next === "no-display";
        if (alone) showOtherStations.set(!none);
        if (none && alone) return;
        if (!none) displayHidingZones.set(true);
        displayHidingZonesStyle.set(next);
    };
    return { view, choose };
};

export const ViewChoice = ({ className }: { className?: string }) => {
    const { view, choose } = useStationView();
    return (
        <div
            role="group"
            aria-label="Stations on the map"
            className={cn(
                "flex min-w-0 gap-0.5 rounded-md border border-input bg-card p-0.5",
                className,
            )}
        >
            {VIEWS.map(({ value, label, icon: Icon }) => (
                <button
                    key={value}
                    type="button"
                    aria-pressed={view === value}
                    onClick={() => choose(value)}
                    className={cn(
                        "flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded py-1 text-xs leading-tight tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        view === value
                            ? "bg-primary font-semibold text-primary-foreground"
                            : "text-foreground hover:bg-accent",
                    )}
                >
                    <Icon className="size-5" aria-hidden />
                    {label}
                </button>
            ))}
        </div>
    );
};

/** To the lines, with the number of those on the map. */
export const LinesButton = () => {
    const count = useStore(shownLines).length;
    return (
        <button
            type="button"
            aria-label={`Lines, ${count} on the map`}
            onClick={() => openPage("stations", "lines")}
            className={cn(
                "relative flex min-w-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md border px-2 max-[359px]:px-1 py-1 text-xs leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-[375px]:min-w-[72px]",
                count > 0
                    ? "border-primary bg-primary font-semibold text-primary-foreground"
                    : "border-input bg-card hover:bg-accent",
            )}
        >
            <Route className="size-5" aria-hidden />
            Lines
            {count > 0 && (
                <span className="absolute right-1 top-1 min-w-4 rounded-full bg-primary-foreground px-1 text-center font-semibold leading-4 tabular-nums text-primary">
                    {count}
                </span>
            )}
        </button>
    );
};
