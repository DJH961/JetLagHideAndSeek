/** The usual map: a zoom comes as one picture, over a coarser one. */
import type * as L from "leaflet";
import { useEffect } from "react";
import { useMap } from "react-leaflet";

import { Picture, type PictureOptions } from "./tilePicture";

export const SmoothTiles = ({
    url,
    eventHandlers,
    below = true,
    ...options
}: L.TileLayerOptions & {
    url: string;
    eventHandlers?: L.LeafletEventHandlerFnMap;
    /** Not where the server asks for few requests. */
    below?: boolean;
}) => {
    const map = useMap();
    useEffect(() => {
        const all: PictureOptions = { ...options, updateWhenZooming: false };
        // Around the sharp ones at once when zooming out
        const coarse =
            below &&
            new Picture(url, {
                ...all,
                tileSize: 1024,
                zoomOffset: -2,
                past: 1.25,
                zIndex: 0,
            } as PictureOptions).addTo(map);
        const sharp = new Picture(url, { ...all, zIndex: 1 } as PictureOptions);
        if (eventHandlers) sharp.on(eventHandlers);
        sharp.addTo(map);
        return () => {
            sharp.remove();
            if (coarse) coarse.remove();
        };
        // The map is drawn anew for another style
    }, [map, url]);
    return null;
};
