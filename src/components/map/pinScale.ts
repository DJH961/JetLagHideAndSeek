/** Question pins get smaller as the map zooms out, and cover less of it. */
import type * as L from "leaflet";

/** Full size from about 14, as high as a player's pin at 13, smallest at 9. */
export const pinScale = (zoom: number) =>
    Math.min(1, Math.max(0.65, 0.65 + (zoom - 9) * 0.07));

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
