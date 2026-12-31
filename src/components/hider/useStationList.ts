import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import _ from "lodash";
import { useEffect, useState } from "react";

import { panelSize } from "@/lib/appearance";
import {
    additionalMapGeoLocations,
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoLocation,
    mergeDuplicates,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import { gps, noGps } from "@/lib/gps";
import type { HiderState } from "@/lib/hider";
import { handMayBeNoted, setSpot } from "@/lib/hiderController";
import { mapPick } from "@/lib/mapOverlays";
import type { StationPlace } from "@/maps/api";
import { extractStationName } from "@/maps/geo-utils";
import { loadAllStations, loadStations } from "@/maps/stations";

/** What stops here, such as trains and a ferry; the main one first. */
export const kindsOf = ({ properties: p }: StationPlace): string[] => {
    const main =
        p.railway === "tram_stop" || p.tram === "yes"
            ? "Tram stop"
            : p.railway === "funicular"
              ? "Funicular stop"
              : p.railway && p.light_rail === "yes"
                ? "Light rail stop"
                : p.railway
                  ? "Train station"
                  : p.amenity === "bus_station"
                    ? "Bus station"
                    : p.highway === "bus_stop" || p.bus === "yes"
                      ? "Bus stop"
                      : null;
    const ferry = p.amenity === "ferry_terminal" || p.platform === "ferry";
    const kinds = [main, ferry && "Ferry stop"].filter((x) => !!x) as string[];
    return kinds.length ? kinds : ["Stop"];
};

const DIRECTIONS = [
    "north",
    "north-east",
    "east",
    "south-east",
    "south",
    "south-west",
    "west",
    "north-west",
];

/** Tells the locations of one station apart. */
const detailOf = (stop: StationPlace, hub: StationPlace) => {
    const [kind] = kindsOf(stop);
    if (stop.properties.platform) return `${kind} ${stop.properties.platform}`;
    const away = Math.round(turf.distance(hub, stop, { units: "meters" }));
    if (away < 5) return kind;
    const bearing = (turf.bearing(hub, stop) + 360) % 360;
    return `${kind}, ${away} m ${DIRECTIONS[Math.round(bearing / 45) % 8]}`;
};

export const stationOf = (
    place: StationPlace,
): NonNullable<HiderState["station"]> => ({
    id: place.properties.id,
    name: extractStationName(place) || "",
    lng: place.geometry.coordinates[0],
    lat: place.geometry.coordinates[1],
});

/** Every exact location of a station. */
export const stopsOf = (place: StationPlace) =>
    (place.stops ?? [place]).map((stop) => ({
        ...stationOf(stop),
        detail: detailOf(stop, place),
    }));

export const nearestStation = (
    stations: StationPlace[],
    at: { lat: number; lng: number },
) =>
    stations.length === 0
        ? null
        : _.minBy(stations.flatMap(stopsOf), (stop) =>
              turf.distance([at.lng, at.lat], [stop.lng, stop.lat]),
          )!;

/** Stations for the current station settings; null while loading. */
const useStations = (
    load: (signal: AbortSignal) => Promise<StationPlace[]>,
    disabled: string[] | null,
) => {
    const settings = [
        useStore(useCustomStations),
        useStore(includeDefaultStations),
        useStore(customStations),
        useStore(displayHidingZonesOptions),
        useStore(mergeDuplicates),
        useStore(hidingRadius),
        useStore(hidingRadiusUnits),
        useStore(polyGeoJSON),
        useStore(mapGeoLocation),
        useStore(additionalMapGeoLocations),
        disabled,
    ];
    const [stations, setStations] = useState<StationPlace[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);

    // Another set of settings starts over, a switched off station doesn't
    useEffect(() => {
        setStations(null);
    }, [...settings.slice(0, -1), attempt]);

    useEffect(() => {
        const controller = new AbortController();
        setError(null);
        load(controller.signal)
            .then((found) => {
                if (!controller.signal.aborted) setStations(found);
            })
            .catch((e) => {
                if (controller.signal.aborted) return;
                setError(e instanceof Error ? e.message : String(e));
            });
        return () => controller.abort();
    }, [...settings, attempt]);

    return { stations, error, reload: () => setAttempt((n) => n + 1) };
};

/** The stations of the game, without the switched off ones. */
export const useStationList = () =>
    useStations(loadStations, useStore(disabledStations));

/** Every station for the settings, switched off ones included. */
export const useAllStations = () => useStations(loadAllStations, null);

export const currentPosition = () =>
    new Promise<{ lat: number; lng: number }>((resolve, reject) => {
        const geolocation = gps();
        if (!geolocation) {
            reject(new Error("This device has no GPS."));
            return;
        }
        geolocation.getCurrentPosition(
            ({ coords }) =>
                resolve({ lat: coords.latitude, lng: coords.longitude }),
            (error) =>
                reject(
                    new Error(
                        noGps.get()
                            ? error.message
                            : error.code === 1
                              ? "Location access is blocked. Allow it in your browser settings."
                              : "No GPS position. Try again or tap on the map.",
                    ),
                ),
            { enableHighAccuracy: true, timeout: 20_000 },
        );
    });

let armed: unknown;

/** Disarms a tap asked for here, but not one another part waits for. */
export const cancelPick = () => {
    if (armed && mapPick.get().pick === armed) {
        mapPick.setKey("pick", undefined);
    }
    armed = undefined;
};

export const pickOnMap = (
    hint: string,
    then: (lat: number, lng: number) => void,
) => {
    // Half height leaves the map usable on phones
    panelSize.set("half");
    mapPick.setKey("pick", {
        hint,
        onPick: (lat, lng) => {
            mapPick.setKey("pick", undefined);
            then(lat, lng);
        },
    });
    armed = mapPick.get().pick;
};

/** Tapped straight from any button; other ways are on "My place". */
export const tapSpot = () =>
    pickOnMap(
        handMayBeNoted.get()
            ? "Tap where you are. Far from GPS it goes into Round notes, which the seekers see"
            : "Tap where you are",
        (lat, lng) => void setSpot(lat, lng),
    );
