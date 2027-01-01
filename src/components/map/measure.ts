/**
 * A ruler between two points of the map. Only on this phone: no part of the
 * questions, the room or the game, and gone with a reload.
 */
import * as turf from "@turf/turf";
import * as L from "leaflet";
import { atom } from "nanostores";

import { defaultUnit } from "@/lib/context";
import { edition } from "@/lib/edition";
import { mapPick } from "@/lib/mapOverlays";

type Spot = { lat: number; lng: number };

export const measure = atom<{ a: Spot; b: Spot } | null>(null);

export const distanceLabel = (metres: number, imperial: boolean) => {
    if (imperial) {
        const miles = metres / 1609.344;
        return miles < 0.1
            ? `${Math.round(metres / 0.3048)} ft`
            : `${miles.toFixed(2)} mi`;
    }
    return metres < 1000
        ? `${Math.round(metres)} m`
        : `${(metres / 1000).toFixed(2)} km`;
};

export const measureFrom = (a: Spot) =>
    mapPick.setKey("pick", {
        hint: "Tap the second point",
        onPick: (lat, lng) => {
            mapPick.setKey("pick", undefined);
            measure.set({ a, b: { lat, lng } });
        },
    });

const isImperial = () => {
    const chosen = edition.get();
    return chosen ? chosen === "imperial" : defaultUnit.get() === "miles";
};

export const attachMeasure = (map: L.Map) => {
    let layers: L.Layer[] = [];
    const clear = () => {
        layers.forEach((layer) => layer.remove());
        layers = [];
    };
    const draw = () => {
        clear();
        const found = measure.get();
        if (!found) return;
        const ends: Spot[] = [found.a, found.b];
        const casing = L.polyline(ends, {
            color: "#fff",
            weight: 7,
            interactive: false,
        });
        const line = L.polyline(ends, {
            color: "#14202B",
            weight: 3,
            dashArray: "2 8",
            interactive: false,
        });
        const label = L.marker(found.a, { zIndexOffset: 2500 }).on(
            "click",
            () => measure.set(null),
        );
        const update = () => {
            casing.setLatLngs(ends);
            line.setLatLngs(ends);
            const [a, b] = ends;
            label.setLatLng([(a.lat + b.lat) / 2, (a.lng + b.lng) / 2]);
            const metres = turf.distance([a.lng, a.lat], [b.lng, b.lat], {
                units: "meters",
            });
            label.setIcon(
                L.divIcon({
                    className: "jl-measure",
                    iconSize: [0, 0],
                    html: `<span>${distanceLabel(metres, isImperial())}&nbsp;&nbsp;\u2715</span>`,
                }),
            );
        };
        const points = ends.map((at, i) => {
            const point = L.marker(at, {
                draggable: true,
                zIndexOffset: 2400,
                title: "Drag to measure from elsewhere",
                icon: L.divIcon({
                    className: "jl-measure-point",
                    iconSize: [44, 44],
                }),
            });
            point.on("drag", () => {
                ends[i] = point.getLatLng().wrap();
                update();
            });
            return point;
        });
        update();
        layers = [casing, line, label, ...points];
        layers.forEach((layer) => layer.addTo(map));
    };
    const stops = [
        measure.listen(draw),
        edition.listen(draw),
        defaultUnit.listen(draw),
    ];
    draw();
    return () => {
        stops.forEach((stop) => stop());
        clear();
    };
};
