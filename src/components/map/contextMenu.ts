import * as turf from "@turf/turf";
import type * as L from "leaflet";
import { LocateFixed, MapPin } from "lucide-react";
import { toast } from "react-toastify";

import { noticeToast } from "@/components/game/NoticeToast";
import { measureFrom } from "@/components/map/measure";
import { addQuestion, defaultUnit, trainStations } from "@/lib/context";
import { edition, EDITIONS } from "@/lib/edition";
import { hider } from "@/lib/hider";
import { setStation as chooseStation } from "@/lib/hiderController";
import { room } from "@/lib/share/roomSession";
import { allStops, extractStationLabel } from "@/maps/geo-utils";

/** Stations closer than this are taken to be the tapped one. */
const STATION_REACH = 150;

type Spot = { lat: number; lng: number };

const presets = () =>
    EDITIONS[
        edition.get() ?? (defaultUnit.get() === "miles" ? "imperial" : "metric")
    ];

const setStation = ({ lat, lng }: Spot) => {
    let station = { id: "custom", name: "Chosen point", lat, lng };
    let best = STATION_REACH;
    for (const place of allStops(
        trainStations.get().map((zone) => zone.properties),
    )) {
        const [x, y] = place.geometry.coordinates;
        const distance = turf.distance([lng, lat], [x, y], { units: "meters" });
        if (distance > best) continue;
        best = distance;
        station = {
            id: place.properties.id,
            name: extractStationLabel(place),
            lat: y,
            lng: x,
        };
    }
    chooseStation(station);
    noticeToast(MapPin, "Your station", {
        detail: String(station.name),
        autoClose: 2000,
    });
};

const copyCoordinates = ({ lat, lng }: Spot) => {
    if (!navigator?.clipboard) {
        toast.error("This browser cannot copy to the clipboard");
        return;
    }
    toast.promise(
        navigator.clipboard.writeText(
            `${Math.abs(lat)}°${lat > 0 ? "N" : "S"}, ${Math.abs(lng)}°${lng > 0 ? "E" : "W"}`,
        ),
        {
            pending: "Copying…",
            success: "Coordinates copied",
            error: "Could not copy the coordinates",
        },
        { autoClose: 1000 },
    );
};

/** The long press menu; rebuilt when the role or room changes. */
export const fillContextMenu = (map: L.Map) => {
    const menu = (map as any).contextmenu;
    if (!menu) return;
    menu.removeAllItems();

    const add = (text: string, run: (spot: Spot) => void) =>
        menu.addItem({
            text,
            callback: (e: L.LeafletMouseEvent) =>
                run({ lat: e.latlng.lat, lng: e.latlng.wrap().lng }),
        });

    const answering = hider.get().enabled && !!room.get();
    if (!answering) {
        add("Add radar", (spot) => {
            const { value, unit } = presets().radar[3];
            addQuestion({
                id: "radius",
                data: { ...spot, radius: value, unit },
            });
        });
        add("Add thermometer", ({ lat, lng }) => {
            const { value, unit } = presets().thermometer[1];
            const [lngB, latB] = turf.destination([lng, lat], value, 90, {
                units: unit,
            }).geometry.coordinates;
            addQuestion({
                id: "thermometer",
                data: { latA: lat, lngA: lng, latB, lngB },
            });
        });
        add("Add tentacles", (spot) =>
            addQuestion({ id: "tentacles", data: spot }),
        );
        add("Add matching", (spot) =>
            addQuestion({ id: "matching", data: spot }),
        );
        add("Add measuring", (spot) =>
            addQuestion({ id: "measuring", data: spot }),
        );
    }

    if (hider.get().enabled) {
        add("Set my station here", setStation);
        add("Set my spot here", (spot) => {
            hider.set({
                ...hider.get(),
                spot: { ...spot, updatedAt: Date.now() },
            });
            noticeToast(LocateFixed, "Spot set", {
                sentence: "Your spot is set",
                autoClose: 2000,
            });
        });
    }

    if (!answering) {
        add("Exclude country", (spot) =>
            addQuestion({
                id: "matching",
                data: {
                    ...spot,
                    same: false,
                    answered: true,
                    cat: { adminLevel: 2 },
                    type: "zone",
                },
            }),
        );
    }
    add("Measure from here", measureFrom);
    add("Copy coordinates", copyCoordinates);
};
