import { useStore } from "@nanostores/react";

import { Satellite } from "@/components/icons";
import { onSatellite, toggleSatellite } from "@/lib/mapStyle";

import { MapButton } from "./MapButton";

/** Between the satellite map and the usual one; filled while on. */
export const SatelliteButton = () => {
    const on = useStore(onSatellite);
    return (
        <MapButton
            icon={Satellite}
            label="Satellite map"
            text="Satellite"
            on={on}
            aria-pressed={on}
            onClick={toggleSatellite}
        />
    );
};
