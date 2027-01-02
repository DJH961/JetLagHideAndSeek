/** Aerial photos as sharp as the screen, with the names on top. */
import * as L from "leaflet";
import { useEffect } from "react";
import { useMap } from "react-leaflet";

import { CARTO_API_KEY } from "@/maps/api/constants";

import { Picture, type PictureOptions, type Tile } from "./tilePicture";

const PHOTOS =
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false";
/** The finest photos asked for; where there are none, coarser ones fill in. */
const FINEST = 20;
const COARSER = 4;
/**
 * Coarser photos below, by how many zooms, and how many screens they reach past
 * each edge: zooming out shows them at once around the sharp ones.
 */
const BELOW = [
    { coarser: 4, past: 4 },
    { coarser: 2, past: 1.5 },
];
/** Where there is no photo yet: dark, as most photos are. */
const NOTHING = "#1b2430";

type Done = (error?: Error, tile?: HTMLElement) => void;

/** Photos whose finest zoom differs from place to place. */
class Photos extends Picture {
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
        const layer = (offset: number, zIndex: number, past?: number) =>
            new Photos(PHOTOS, {
                attribution:
                    "Photos &copy; Esri, Maxar, Earthstar Geographics, GIS User Community",
                tileSize: 256 / 2 ** offset,
                zoomOffset: offset,
                maxNativeZoom: Math.min(FINEST - offset, 22),
                // While zooming, what is there only grows or shrinks
                updateWhenZooming: false,
                maxZoom: 22,
                minZoom: Math.max(2, -offset),
                noWrap: true,
                zIndex,
                past,
            } as PictureOptions);
        const below = BELOW.map(({ coarser, past }, i) =>
            layer(-coarser, i, past).addTo(map),
        );
        const photos = layer(sharp, 2).on(eventHandlers).addTo(map);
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
        const { style } = map.getContainer();
        style.backgroundColor = NOTHING;
        return () => {
            photos.remove();
            names.remove();
            below.forEach((x) => x.remove());
            style.backgroundColor = "";
        };
    }, [map]);
    return null;
};
