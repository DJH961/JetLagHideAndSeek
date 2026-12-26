import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { useEffect, useState } from "react";

import {
    customStations,
    displayHidingZonesOptions,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoLocation,
    mergeDuplicates,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import type { HiderState } from "@/lib/hider";
import type { StationPlace } from "@/maps/api";
import { extractStationName } from "@/maps/geo-utils";
import { loadStations } from "@/maps/stations";

export const stationOf = (
    place: StationPlace,
): NonNullable<HiderState["station"]> => ({
    id: place.properties.id,
    name: extractStationName(place) || "",
    lng: place.geometry.coordinates[0],
    lat: place.geometry.coordinates[1],
});

export const nearestStation = (
    stations: StationPlace[],
    at: { lat: number; lng: number },
) =>
    stations.length === 0
        ? null
        : stationOf(
              turf.nearestPoint(
                  turf.point([at.lng, at.lat]),
                  turf.featureCollection(stations),
              ) as unknown as StationPlace,
          );

/** All stations for the current station settings; null while loading. */
export const useStationList = () => {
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
    ];
    const [stations, setStations] = useState<StationPlace[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        setStations(null);
        setError(null);
        loadStations(controller.signal)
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
