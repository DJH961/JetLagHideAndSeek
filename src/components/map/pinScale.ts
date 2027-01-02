/** Question pins get smaller as the map zooms out, and cover less of it. */
import type * as L from "leaflet";

/**
 * Larger than the pins of players (47 pixels high), which matter less: 56 from
 * zoom 13 on, as high as they are at about 10, and smallest at 8.
 */
export const pinScale = (zoom: number) =>
    Math.min(1.08, Math.max(0.75, 0.75 + (zoom - 8) * 0.066));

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
