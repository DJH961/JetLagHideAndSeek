/** Which map is below everything, and the quick way to the satellite one. */
import { persistentAtom } from "@nanostores/persistent";
import { computed } from "nanostores";

import { isDark } from "@/lib/appearance";
import { baseTileLayer } from "@/lib/context";

export type MapStyle = ReturnType<typeof baseTileLayer.get>;

/** The style to go back to from the satellite map. */
export const styleBefore = persistentAtom<MapStyle>(
    "mapStyleBefore",
    "transport",
);

export const chooseMapStyle = (style: MapStyle) => {
    const now = baseTileLayer.get();
    if (style === "satellite" && now !== "satellite") styleBefore.set(now);
    baseTileLayer.set(style);
};

export const toggleSatellite = () => {
    const before = styleBefore.get();
    chooseMapStyle(
        baseTileLayer.get() !== "satellite"
            ? "satellite"
            : before === "satellite"
              ? "transport"
              : before,
    );
};

export const onSatellite = computed(baseTileLayer, (x) => x === "satellite");
/** Whether thin lines on the map need to be bright. */
export const needsBright = computed(
    [isDark, onSatellite],
    (dark, satellite) => dark || satellite,
);
