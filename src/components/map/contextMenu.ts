import * as turf from "@turf/turf";
import * as L from "leaflet";
import { LocateFixed, MapPin } from "lucide-react";
import { toast } from "react-toastify";

import { noticeToast } from "@/components/game/NoticeToast";
import { measureFrom } from "@/components/map/measure";
import { addQuestion, defaultUnit, trainStations } from "@/lib/context";
import { edition, EDITIONS } from "@/lib/edition";
import { gameClock, houseRules, sizeNow } from "@/lib/game/ledger";
import { hasTentacles } from "@/lib/game/rules";
import { hider, hidesLocation } from "@/lib/hider";
import {
    isFixed,
    setSpot,
    setStation as chooseStation,
    spotState,
} from "@/lib/hiderController";
import { room } from "@/lib/share/roomSession";
import { allStops, extractStationLabel } from "@/maps/geo-utils";

/** Stations closer than this are taken to be the tapped one. */
const STATION_REACH = 150;

type Spot = { lat: number; lng: number };

const presets = () =>
    EDITIONS[
        edition.get() ?? (defaultUnit.get() === "miles" ? "imperial" : "metric")
    ];

/** Asks at the place itself, as the finger may just have rested there. */
const confirmAt = (
    map: L.Map,
    { lat, lng }: Spot,
    { title, text, action }: { title: string; text: string; action: string },
    run: () => void,
) => {
    const node = document.createElement("div");
    node.className = "jl-popup";
    const heading = document.createElement("strong");
    heading.textContent = title;
    const body = document.createElement("span");
    body.textContent = text;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action;
    button.onclick = () => {
        map.closePopup();
        run();
    };
    node.append(heading, body, button);
    L.popup({ closeButton: true, minWidth: 180 })
        .setLatLng([lat, lng])
        .setContent(node)
        .openOn(map);
};

/** Without a game only: it counts as an answer nobody gave. */
const excludesCountry = () => {
    const clock = gameClock.get();
    return !room.get() && !(clock && clock.foundAt === null);
};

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
    // The zone may be fixed, which it says itself
    if (!chooseStation(station)) return;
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
        if (hasTentacles(sizeNow.get(), houseRules.get())) {
            add("Add tentacles", (spot) =>
                addQuestion({ id: "tentacles", data: spot }),
            );
        }
        add("Add matching", (spot) =>
            addQuestion({ id: "matching", data: spot }),
        );
        add("Add measuring", (spot) =>
            addQuestion({ id: "measuring", data: spot }),
        );
    }

    // It would name the station of now
    if (hider.get().enabled && !hidesLocation.get()) {
        add("Set my station here", (spot) => {
            const { station } = hider.get();
            if (!station) return setStation(spot);
            confirmAt(
                map,
                spot,
                {
                    title: "Move your station here?",
                    text: `Now it is ${station.name || "an unnamed stop"}.`,
                    action: "Move it",
                },
                () => setStation(spot),
            );
        });
        add("Set my spot here", (spot) => {
            const set = () => {
                if (!setSpot(spot.lat, spot.lng)) return;
                noticeToast(LocateFixed, "Spot set", {
                    sentence: "Your spot is set",
                    autoClose: 2000,
                });
            };
            if (!hider.get().spot || isFixed(spotState.get())) return set();
            confirmAt(
                map,
                spot,
                {
                    title: "Move your spot here?",
                    text: "Endgame answers count from it.",
                    action: "Move it",
                },
                set,
            );
        });
    }

    if (excludesCountry()) {
        add("Exclude country", (spot) =>
            confirmAt(
                map,
                spot,
                {
                    title: "Rule out this whole country?",
                    text: "Adds an answered question to your list.",
                    action: "Rule it out",
                },
                () => {
                    // A game may have begun meanwhile
                    if (!excludesCountry()) return;
                    addQuestion({
                        id: "matching",
                        data: {
                            ...spot,
                            same: false,
                            answered: true,
                            cat: { adminLevel: 2 },
                            type: "zone",
                        },
                    });
                },
            ),
        );
    }
    add("Measure from here", measureFrom);
    add("Copy coordinates", copyCoordinates);
};
