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
/** Of the photos below: a few of these fill the whole screen. */
const BELOW = 10;
/** Where there is no photo yet: dark, as most photos are. */
const NOTHING = "#1b2430";

type Done = (error?: Error, tile?: HTMLElement) => void;

/** What Leaflet knows of its tiles; not part of its types. */
interface Tile {
    el: HTMLElement;
    coords: L.Coords;
    loaded?: number;
}

/** Photos whose finest zoom differs from place to place. */
class Photos extends L.TileLayer {
    declare _tileZoom: number | undefined;

    /**
     * Leaflet drops what still loads when the zoom changes, and takes each box
     * for that, as it asks an `img`. The map was blank until the new ones came.
     */
    _abortLoading() {
        for (const [key, { el, coords, loaded }] of Object.entries(
            this._tiles as Record<string, Tile>,
        )) {
            if (loaded || coords.z === this._tileZoom) continue;
            const img = el.querySelector("img")!;
            img.onload = img.onerror = null;
            img.removeAttribute("src");
            el.remove();
            delete this._tiles[key];
        }
    }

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
        const layer = (finest: number, zIndex: number) =>
            new Photos(PHOTOS, {
                attribution:
                    "Photos &copy; Esri, Maxar, Earthstar Geographics, GIS User Community",
                tileSize: 256 >> sharp,
                zoomOffset: sharp,
                maxNativeZoom: finest - sharp,
                maxZoom: 22,
                minZoom: 2,
                noWrap: true,
                zIndex,
            });
        // Blurred, but there at once where the sharp ones are still to come
        const below = layer(BELOW, 0).addTo(map);
        const photos = layer(FINEST, 1).on(eventHandlers).addTo(map);
        const { style } = map.getContainer();
        style.backgroundColor = NOTHING;
        return () => {
            photos.remove();
            below.remove();
            style.backgroundColor = "";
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
