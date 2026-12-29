import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { useMemo } from "react";

import { useStationList } from "@/components/hider/useStationList";
import { hidingRadiusUnits, trainStations } from "@/lib/context";
import { spotsOf } from "@/lib/game/travelAgent";
import { zoneRadius } from "@/lib/zoneRadius";

/** The stations left by the answers so far, and the zone radius in metres. */
export const usePossible = () => {
    const { stations } = useStationList();
    // If this phone has worked them out
    const open = useStore(trainStations);
    const radius = turf.convertLength(
        useStore(zoneRadius),
        useStore(hidingRadiusUnits),
        "meters",
    );
    const possible = useMemo(() => {
        const ids = new Set(open.map((s) => s.properties.properties.id));
        const fitting = (stations ?? []).filter((s) =>
            ids.has(s.properties.id),
        );
        return spotsOf(fitting.length ? fitting : stations);
    }, [open, stations]);
    return { stations, possible, radius };
};
