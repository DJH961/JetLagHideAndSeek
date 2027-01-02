/** Pins get smaller as the map zooms out, and cover less of it. */
import type * as L from "leaflet";

/**
 * Of questions and players alike, so that questions always stay the larger
 * ones, see `map.css`: full size from zoom 13 on, smallest at 8.
 */
export const pinScale = (zoom: number) =>
    Math.min(1, Math.max(0.7, 0.7 + (zoom - 8) * 0.06));

export const attachPinScale = (map: L.Map) => {
    const { style } = map.getContainer();
    const set = (zoom: number) =>
        style.setProperty("--jl-pin-scale", pinScale(zoom).toFixed(3));
    const now = () => set(map.getZoom());
    // Already on the way, not only once a zoom is over
    const ahead = ({ zoom }: L.ZoomAnimEvent) => set(zoom);
    now();
    map.on("zoom", now).on("zoomanim", ahead);
    return () => {
        map.off("zoom", now).off("zoomanim", ahead);
        style.removeProperty("--jl-pin-scale");
    };
};
