import { type Shown, sidesOf } from "@/lib/game/mapInfo";
import type { Overlay } from "@/lib/mapOverlays";

/** As planning draws an answer: what stays is blue, the rest grey. */
export const infoOverlays = (info: Shown, colorblind: boolean): Overlay[] => {
    const { out, open } = sidesOf(info);
    return [
        {
            type: "area",
            id: "curse-out",
            area: out,
            fill: "#6B7280",
            fillOpacity: 0.45,
            stroke: "#6B7280",
            dashed: true,
            label: "Ruled out",
        },
        {
            type: "area",
            id: "curse-in",
            area: open,
            fill: "#0072B2",
            fillOpacity: 0.3,
            stroke: "#0072B2",
            strong: true,
            label: "Still possible",
            pattern: colorblind ? "diagonal" : undefined,
        },
    ];
};
