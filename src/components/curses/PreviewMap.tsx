/** A small still map in a sheet: what a choice looks like before it is sent. */
import * as turf from "@turf/turf";
import type { Map as LeafletMap, TileLayer } from "leaflet";
import { map as store } from "nanostores";
import { useEffect, useRef } from "react";

import { leafletMapContext } from "@/lib/context";
import type { mapOverlays, Overlay } from "@/lib/mapOverlays";

/** The background of the big map, so that both look the same. */
const background = (L: typeof import("leaflet")) => {
    let found: TileLayer | undefined;
    leafletMapContext.get()?.eachLayer((layer) => {
        if (!found && layer instanceof L.TileLayer) found = layer;
    });
    const url = (found as unknown as { _url?: string } | undefined)?._url;
    return url ? new L.TileLayer(url, { ...found!.options }) : undefined;
};

export const PreviewMap = ({
    label,
    around,
    overlays,
    onOpen,
}: {
    label: string;
    around: { lat: number; lng: number; metres: number };
    /** Drawn just as on the big map. */
    overlays: Overlay[];
    onOpen: () => void;
}) => {
    const box = useRef<HTMLDivElement>(null);
    const drawn = JSON.stringify([overlays, around]);
    useEffect(() => {
        let map: LeafletMap | undefined;
        let detach: (() => void) | undefined;
        let observer: ResizeObserver | undefined;
        let gone = false;
        // Both are there already, with the big map
        void Promise.all([
            import("leaflet"),
            import("@/components/map/overlayLayers"),
        ]).then(([L, { attachOverlays }]) => {
            if (gone || !box.current) return;
            map = L.map(box.current, {
                attributionControl: false,
                zoomControl: false,
                dragging: false,
                scrollWheelZoom: false,
                doubleClickZoom: false,
                touchZoom: false,
                boxZoom: false,
                keyboard: false,
                zoomAnimation: false,
                fadeAnimation: false,
            });
            const [west, south, east, north] = turf.bbox(
                turf.circle([around.lng, around.lat], around.metres * 1.05, {
                    units: "meters",
                }),
            );
            const small = map;
            const fit = () =>
                small.fitBounds(
                    [
                        [south, west],
                        [north, east],
                    ],
                    { animate: false },
                );
            fit();
            // In a panel which was closed it had no size yet
            observer = new ResizeObserver(() => {
                small.invalidateSize({ animate: false });
                fit();
            });
            observer.observe(box.current);
            background(L)?.addTo(map);
            detach = attachOverlays(
                map,
                store({ preview: overlays }) as unknown as typeof mapOverlays,
            );
        });
        return () => {
            gone = true;
            observer?.disconnect();
            detach?.();
            map?.remove();
        };
    }, [drawn]);
    return (
        <button
            type="button"
            aria-label={label}
            className="relative isolate h-56 w-full shrink-0 overflow-hidden rounded-md border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={onOpen}
        >
            <div ref={box} aria-hidden className="absolute inset-0" />
        </button>
    );
};
