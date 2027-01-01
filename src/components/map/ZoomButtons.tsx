import { useEffect, useState } from "react";
import { useMap } from "react-leaflet";

import { Minus, Plus } from "@/components/icons";

import { MapButton, MapButtons } from "./MapButton";

export const ZoomButtons = () => {
    const map = useMap();
    const [zoom, setZoom] = useState(() => map.getZoom());
    useEffect(() => {
        const update = () => setZoom(map.getZoom());
        map.on("zoomend zoomlevelschange", update);
        return () => {
            map.off("zoomend zoomlevelschange", update);
        };
    }, [map]);
    return (
        <MapButtons>
            <MapButton
                icon={Plus}
                label="Zoom in"
                disabled={zoom >= map.getMaxZoom()}
                className="disabled:text-muted-foreground"
                onClick={() => map.zoomIn()}
            />
            <MapButton
                icon={Minus}
                label="Zoom out"
                disabled={zoom <= map.getMinZoom()}
                className="disabled:text-muted-foreground"
                onClick={() => map.zoomOut()}
            />
        </MapButtons>
    );
};
