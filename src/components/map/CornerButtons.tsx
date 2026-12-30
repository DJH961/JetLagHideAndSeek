import { useStore } from "@nanostores/react";
import * as L from "leaflet";
import { Crosshair } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useMap } from "react-leaflet";
import { toast } from "react-toastify";

import { coversOf } from "@/components/map/view";
import { panel, panelSize } from "@/lib/appearance";
import { followMe } from "@/lib/context";
import { hidesLocation } from "@/lib/hider";

/** The height of a button and its gap, in pixels. */
const STEP = 52;
/** Where the column starts, as in globals.css. */
const COLUMN_TOP = 60;

/** Lays the buttons in rows where a column would run out of the map. */
const fitCorner = (map: L.Map, corner: HTMLElement) => {
    let frame = 0;
    const bar = document.querySelector('[data-tutorial-id="role-switch"]')
        ?.parentElement?.parentElement;
    const fit = () => {
        // Without the row itself, which counts as covering the map
        corner.classList.remove("jl-corner-row", "jl-corner-tight");
        const { top, bottom } = coversOf(map);
        const buttons = [
            ...corner.querySelectorAll<HTMLElement>("a, button"),
        ].filter(
            (x) =>
                x.getClientRects().length > 0 &&
                !x.closest(".leaflet-control-easyPrint, .jl-views"),
        );
        const width = buttons.reduce((sum, x) => sum + x.offsetWidth + 8, 8);
        const free = map.getSize().y - bottom - COLUMN_TOP;
        const row = buttons.length * STEP > free;
        const right = Math.max(
            0,
            ...[...(bar?.children ?? [])].map(
                (x) => x.getBoundingClientRect().right,
            ),
        );
        const beside =
            map.getContainer().getBoundingClientRect().right - right > width;
        corner.classList.toggle("jl-corner-row", row);
        corner.classList.toggle(
            "jl-corner-tight",
            row && width > map.getSize().x,
        );
        corner.style.setProperty(
            "--jl-corner-top",
            `${(beside ? 0 : top) + 8}px`,
        );
    };
    const soon = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(fit);
    };
    const sizes = new ResizeObserver(soon);
    if (bar) sizes.observe(bar);
    const buttons = new MutationObserver(soon);
    buttons.observe(corner, { childList: true, subtree: true });
    map.on("resize", soon);
    const stops = [panel.listen(soon), panelSize.listen(soon)];
    soon();
    return () => {
        cancelAnimationFrame(frame);
        sizes.disconnect();
        buttons.disconnect();
        map.off("resize", soon);
        stops.forEach((stop) => stop());
    };
};

/** Puts buttons below the map's own ones in the top right corner. */
export const CornerButtons = ({ children }: { children: ReactNode }) => {
    const map = useMap();
    const [corner, setCorner] = useState<HTMLElement | null>(null);

    useEffect(() => {
        setCorner(
            map
                .getContainer()
                .querySelector<HTMLElement>(
                    ".leaflet-control-container .leaflet-top.leaflet-right",
                ),
        );
    }, [map]);
    useEffect(() => (corner ? fitCorner(map, corner) : undefined), [corner]);

    if (!corner) return null;
    return createPortal(
        <div
            // A tap here must not count as a tap on the map
            ref={(node) => {
                if (node) L.DomEvent.disableClickPropagation(node);
            }}
            className="leaflet-control jl-corner flex flex-col items-end gap-2"
        >
            {children}
        </div>,
        corner,
    );
};

/** Turns "Show me on the map" on, and goes to where I am. */
export const ShowMeButton = () => {
    const map = useMap();
    const on = useStore(followMe);
    const hidden = useStore(hidesLocation);

    const show = () => {
        followMe.set(true);
        if (!navigator.geolocation) {
            toast.error("This browser has no location.");
            return;
        }
        navigator.geolocation.getCurrentPosition(
            ({ coords }) =>
                map.setView(
                    [coords.latitude, coords.longitude],
                    Math.max(map.getZoom(), 15),
                ),
            (error) =>
                toast.error(
                    error.code === 1
                        ? "Location is blocked. Allow it for this site in your browser settings."
                        : "Unable to access your location.",
                    { toastId: "show-me-error" },
                ),
            { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
        );
    };

    // Going there would show the place
    if (hidden) return null;
    return (
        <button
            type="button"
            aria-label={on ? "Center the map on me" : "Show me on the map"}
            onClick={show}
            className="leaflet-full-screen-specific-name flex size-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md border border-input bg-card text-foreground shadow-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <Crosshair aria-hidden className="size-5" />
            {!on && <span className="text-[11px] leading-none">Me</span>}
        </button>
    );
};
