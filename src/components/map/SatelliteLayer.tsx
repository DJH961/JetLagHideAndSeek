/** Aerial photos as sharp as the screen, with the names on top. */
import * as L from "leaflet";
import { useEffect } from "react";
import { TileLayer, useMap } from "react-leaflet";

import { CARTO_API_KEY } from "@/maps/api/constants";

const PHOTOS =
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false";
/** The finest photos asked for; where there are none, coarser ones fill in. */
const FINEST = 20;
const COARSER = 4;

type Done = (error?: Error, tile?: HTMLElement) => void;

/** Photos whose finest zoom differs from place to place. */
class Photos extends L.TileLayer {
    createTile(coords: L.Coords, done: Done) {
        const { x: size } = this.getTileSize();
        const box = document.createElement("div");
        box.style.overflow = "hidden";
        const img = document.createElement("img");
        img.alt = "";
        img.style.cssText = "position:absolute;max-width:none";
        box.append(img);
        const z = coords.z + (this.options.zoomOffset ?? 0);
        let up = 0;
        const load = () => {
            const part = 2 ** up;
            img.style.width = img.style.height = `${size * part}px`;
            img.style.left = `${-(coords.x % part) * size}px`;
            img.style.top = `${-(coords.y % part) * size}px`;
            img.src = L.Util.template(PHOTOS, {
                x: Math.floor(coords.x / part),
                y: Math.floor(coords.y / part),
                z: z - up,
            });
        };
        img.onload = () => done(undefined, box);
        img.onerror = () => {
            // Offline a coarser one will not come either
            if (!navigator.onLine || up === COARSER || z - up <= 2) {
                done(new Error("No photo"), box);
                return;
            }
            up++;
            load();
        };
        load();
        return box;
    }
}

export const SatelliteLayer = ({
    eventHandlers,
}: {
    eventHandlers: L.LeafletEventHandlerFnMap;
}) => {
    const map = useMap();
    useEffect(() => {
        // Two pixels of the photo for each of the map on a sharp screen
        const sharp = L.Browser.retina ? 1 : 0;
        const photos = new Photos(PHOTOS, {
            attribution:
                "Photos &copy; Esri, Maxar, Earthstar Geographics, GIS User Community",
            tileSize: 256 >> sharp,
            zoomOffset: sharp,
            maxNativeZoom: FINEST - sharp,
            maxZoom: 22,
            minZoom: 2,
            noWrap: true,
        })
            .on(eventHandlers)
            .addTo(map);
        return () => {
            photos.remove();
        };
    }, [map]);
    return (
        <TileLayer
            url={`https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png?key=${CARTO_API_KEY}`}
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
            className="jl-photo-names"
            subdomains="abcd"
            maxNativeZoom={20}
            maxZoom={22}
            minZoom={2}
            noWrap
            zIndex={2}
        />
    );
};
