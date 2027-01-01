import { useStore } from "@nanostores/react";
import * as L from "leaflet";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useMap } from "react-leaflet";
import { toast } from "react-toastify";

import { Crosshair } from "@/components/icons";
import { bringIntoView, coversOf } from "@/components/map/view";
import { panel, panelSize } from "@/lib/appearance";
import { followMe } from "@/lib/context";
import { gps, handPlace, noGps } from "@/lib/gps";
import { hider, hidesLocation } from "@/lib/hider";
import { openPage } from "@/lib/panelPages";
import { placeMe } from "@/lib/placeMe";

import { MapButton } from "./MapButton";

/** The height of a button in its group, and the room between two groups. */
const STEP = 46;
const GAP = 12;
/** Where the column starts, as in globals.css. */
const COLUMN_TOP = 60;

/** Lays the buttons in rows where a column would run out of the map. */
const fitCorner = (map: L.Map, corner: HTMLElement) => {
    let frame = 0;
    const bar = document.querySelector('[data-tutorial-id="role-switch"]')
        ?.parentElement?.parentElement;
    const fit = () => {
        // Without the row itself, which counts as covering the map
        corner.classList.remove("jl-corner-row");
        const { top, bottom } = coversOf(map);
        const buttons = [
            ...corner.querySelectorAll<HTMLElement>("a, button"),
        ].filter(
            (x) =>
                x.getClientRects().length > 0 &&
                !x.closest(".leaflet-control-easyPrint, .jl-views"),
        );
        const width = buttons.reduce((sum, x) => sum + x.offsetWidth + 6, 16);
        const free = map.getSize().y - bottom - COLUMN_TOP;
        const groups = corner.querySelectorAll(".jl-map-buttons").length;
        const row = buttons.length * STEP + groups * GAP > free;
        const right = Math.max(
            0,
            ...[...(bar?.children ?? [])].map(
                (x) => x.getBoundingClientRect().right,
            ),
        );
        const beside =
            map.getContainer().getBoundingClientRect().right - right > width;
        corner.classList.toggle("jl-corner-row", row);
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
            className="leaflet-control jl-corner"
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

    /** Above an open panel. */
    const goTo = (lat: number, lng: number, zoom: number) =>
        bringIntoView(map, L.latLngBounds([[lat, lng]]), {
            zoom: Math.max(map.getZoom(), zoom),
        });

    const show = () => {
        if (noGps.get()) {
            const { enabled, spot, station } = hider.get();
            const me = enabled ? (spot ?? station) : handPlace.get();
            if (me) goTo(me.lat, me.lng, 13);
            if (!enabled) placeMe();
            else if (!me) openPage("hider", "place");
            return;
        }
        followMe.set(true);
        const geolocation = gps();
        if (!geolocation) {
            toast.error("This browser has no location.");
            return;
        }
        geolocation.getCurrentPosition(
            ({ coords }) => goTo(coords.latitude, coords.longitude, 15),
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
        <MapButton
            icon={Crosshair}
            label={on ? "Center the map on me" : "Show me on the map"}
            text="Me"
            onClick={show}
        />
    );
};
