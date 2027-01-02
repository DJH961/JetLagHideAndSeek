/** Aerial photos as sharp as the screen, with the names on top. */
import type * as L from "leaflet";
import { useEffect } from "react";
import { useMap } from "react-leaflet";

import { CARTO_API_KEY } from "@/maps/api/constants";

import { PhotoCanvas } from "./photoCanvas";
import { Picture, type PictureOptions } from "./tilePicture";

export const SatelliteLayer = ({
    eventHandlers,
}: {
    eventHandlers: L.LeafletEventHandlerFnMap;
}) => {
    const map = useMap();
    useEffect(() => {
        const photos = new PhotoCanvas({
            attribution:
                '&copy; <a href="https://www.esri.com" title="Esri, Maxar, Earthstar Geographics, GIS User Community">Esri, Maxar</a>',
        });
        photos.on(eventHandlers).addTo(map);
        const names = new Picture(
            `https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png?key=${CARTO_API_KEY}`,
            {
                attribution:
                    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
                className: "jl-photo-names",
                subdomains: "abcd",
                maxNativeZoom: 20,
                maxZoom: 22,
                minZoom: 2,
                noWrap: true,
                updateWhenZooming: false,
                zIndex: 3,
                swap: true,
            } as PictureOptions,
        ).addTo(map);
        return () => {
            photos.remove();
            names.remove();
        };
    }, [map]);
    return null;
};
