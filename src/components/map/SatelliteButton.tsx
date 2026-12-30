import { useStore } from "@nanostores/react";
import { Map as MapIcon, Satellite } from "lucide-react";

import { onSatellite, toggleSatellite } from "@/lib/mapStyle";

/** Between the satellite map and the usual one; says what a tap gives. */
export const SatelliteButton = () => {
    const on = useStore(onSatellite);
    const Icon = on ? MapIcon : Satellite;
    return (
        <button
            type="button"
            aria-label={on ? "Map without satellite" : "Satellite map"}
            onClick={toggleSatellite}
            className="jl-satellite flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md border border-input bg-card text-foreground shadow-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <Icon aria-hidden className="size-5" />
            <span className="text-xs leading-none">
                {on ? "Map" : "Satellite"}
            </span>
        </button>
    );
};
