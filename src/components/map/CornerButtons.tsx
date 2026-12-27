import { useStore } from "@nanostores/react";
import * as L from "leaflet";
import { Crosshair } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useMap } from "react-leaflet";
import { toast } from "react-toastify";

import { followMe } from "@/lib/context";

/** Puts buttons below the map's own ones in the top right corner. */
export const CornerButtons = ({ children }: { children: ReactNode }) => {
    const map = useMap();
    const [corner, setCorner] = useState<Element | null>(null);

    useEffect(() => {
        setCorner(
            map
                .getContainer()
                .querySelector(
                    ".leaflet-control-container .leaflet-top.leaflet-right",
                ),
        );
    }, [map]);

    if (!corner) return null;
    return createPortal(
        <div
            // A tap here must not count as a tap on the map
            ref={(node) => {
                if (node) L.DomEvent.disableClickPropagation(node);
            }}
            className="leaflet-control flex flex-col items-end gap-2"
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

    return (
        <button
            type="button"
            aria-label={on ? "Centre the map on me" : "Show me on the map"}
            onClick={show}
            className="leaflet-full-screen-specific-name flex size-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md border border-input bg-card text-foreground shadow-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <Crosshair aria-hidden className="size-5" />
            {!on && (
                <span className="text-[11px] leading-none">Me</span>
            )}
        </button>
    );
};
