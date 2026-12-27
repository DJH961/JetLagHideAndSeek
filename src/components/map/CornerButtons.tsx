import * as L from "leaflet";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useMap } from "react-leaflet";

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
