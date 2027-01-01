import * as turf from "@turf/turf";
import * as L from "leaflet";

import { categoriesOf } from "@/components/cards/categories";
import { noticeToast } from "@/components/game/NoticeToast";
import { LocateFixed, MapPin } from "@/components/icons";
import { measureFrom } from "@/components/map/measure";
import { addQuestion, defaultUnit, trainStations } from "@/lib/context";
import { copyCoordinates } from "@/lib/copyCoordinates";
import { edition, EDITIONS, EXPERT_DISTANCES } from "@/lib/edition";
import { enterAsked, gameClock, houseRules, sizeNow } from "@/lib/game/ledger";
import { stopForRest } from "@/lib/game/resting";
import { hasShortList, isAsked, kindFields } from "@/lib/game/rules";
import { tentacleDistance, tentacleKinds } from "@/lib/game/rules";
import { mapsPointUrl } from "@/lib/googleMaps";
import { hider, hidesLocation } from "@/lib/hider";
import {
    HAND_NOTED,
    handIsNoted,
    isFixed,
    lockSpot,
    setSpot,
    setStation as chooseStation,
    spotMode,
    spotState,
} from "@/lib/hiderController";
import { room } from "@/lib/share/roomSession";
import { allStops, extractStationLabel } from "@/maps/geo-utils";
import { METRIC_IDS } from "@/maps/weather";

/** Stations closer than this are taken to be the tapped one. */
const STATION_REACH = 150;

type Spot = { lat: number; lng: number };

const editionNow = () =>
    edition.get() ?? (defaultUnit.get() === "miles" ? "imperial" : "metric");

const listed = (type: "radius" | "thermometer") =>
    hasShortList(type, houseRules.get())
        ? EXPERT_DISTANCES[editionNow()][type][sizeNow.get()]
        : EDITIONS[editionNow()][type === "radius" ? "radar" : "thermometer"];

/** The first one in play, as the usual one may be left out. */
const firstOf = (kind: "matching" | "measuring") => {
    const [first] = categoriesOf(kind, houseRules.get());
    return first && kindFields(kind, first.value);
};

/** Asks at the place itself, as the finger may just have rested there. */
const confirmAt = (
    map: L.Map,
    { lat, lng }: Spot,
    { title, text, action }: { title: string; text: string; action: string },
    run: () => void,
    /** Another button beside it. */
    also?: { action: string; run: () => void },
) => {
    const node = document.createElement("div");
    node.className = "jl-popup";
    const heading = document.createElement("strong");
    heading.textContent = title;
    const body = document.createElement("span");
    body.textContent = text;
    const buttons = document.createElement("div");
    buttons.className = "flex gap-1 [&>button]:flex-1";
    for (const choice of [{ action, run }, ...(also ? [also] : [])]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = choice.action;
        button.onclick = () => {
            map.closePopup();
            choice.run();
        };
        buttons.append(button);
    }
    node.append(heading, body, buttons);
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

/** Without the app of the seekers, a hider adds what they ask right now. */
const enter = (question: Parameters<typeof addQuestion>[0]) =>
    enterAsked(addQuestion(question));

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

    /** Not in a rest, when nobody plans. */
    const addPlan = (text: string, run: (spot: Spot) => void) =>
        add(text, (spot) => {
            if (!stopForRest()) run(spot);
        });

    const answering = hider.get().enabled && !!room.get();
    if (!answering) {
        if (isAsked("radius", houseRules.get())) {
            addPlan("Add radar", (spot) => {
                const { value, unit } = listed("radius")[3];
                enter({
                    id: "radius",
                    data: { ...spot, radius: value, unit },
                });
            });
        }
        if (isAsked("thermometer", houseRules.get())) {
            addPlan("Add thermometer", ({ lat, lng }) => {
                const { value, unit } = listed("thermometer")[1];
                const [lngB, latB] = turf.destination([lng, lat], value, 90, {
                    units: unit,
                }).geometry.coordinates;
                enter({
                    id: "thermometer",
                    data: { latA: lat, lngA: lng, latB, lngB },
                });
            });
        }
        const [kind] = tentacleKinds(sizeNow.get(), houseRules.get());
        if (kind) {
            addPlan("Add tentacles", (spot) => {
                const { value, unit } = tentacleDistance(
                    editionNow(),
                    kind,
                    sizeNow.get(),
                    houseRules.get(),
                );
                enter({
                    id: "tentacles",
                    data: {
                        ...spot,
                        ...kindFields("tentacles", kind),
                        radius: value,
                        unit,
                    } as any,
                });
            });
        }
        addPlan("Add matching", (spot) =>
            enter({
                id: "matching",
                data: { ...spot, ...firstOf("matching") },
            } as any),
        );
        const metric = METRIC_IDS.find((id) =>
            isAsked(`weather:${id}`, houseRules.get()),
        );
        if (metric) {
            addPlan("Add weather", (spot) =>
                enter({ id: "weather", data: { ...spot, metric } }),
            );
        }
        if (houseRules.get().measuring !== false) {
            addPlan("Add measuring", (spot) =>
                enter({
                    id: "measuring",
                    data: { ...spot, ...firstOf("measuring") },
                } as any),
            );
        }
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
            const noted = handIsNoted(spot);
            // Both say so themselves
            const locked =
                isFixed(spotState.get()) || spotMode.get() === "lock";
            const known = !hider.get().spot;
            if (locked || (known && !noted)) return set();
            confirmAt(
                map,
                spot,
                {
                    title: known
                        ? "Set your spot here?"
                        : "Move your spot here?",
                    text: noted ? HAND_NOTED : "Endgame answers count from it.",
                    action: known ? "Set it" : "Move it",
                },
                set,
                spotMode.get() === "endgame"
                    ? undefined
                    : {
                          action: "And lock it",
                          run: () => {
                              if (setSpot(spot.lat, spot.lng)) lockSpot();
                          },
                      },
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
                    enter({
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
    addPlan("Measure from here", measureFrom);
    add("Copy coordinates", copyCoordinates);
    add("Open in Google Maps", (spot) =>
        window.open(mapsPointUrl(spot), "_blank", "noopener,noreferrer"),
    );
};
