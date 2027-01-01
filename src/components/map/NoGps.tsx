/** The map while the player plays without GPS: where I am. */
import { useStore } from "@nanostores/react";
import { useEffect } from "react";

import { handPlace, noGps } from "@/lib/gps";
import { hider } from "@/lib/hider";
import { mapOverlays } from "@/lib/mapOverlays";
import { placeMe } from "@/lib/placeMe";

/** A seeker on the map, to be dragged. A hider has their spot. */
const useMyPlace = () => {
    const without = useStore(noGps);
    const place = useStore(handPlace);
    const hiding = useStore(hider).enabled;
    useEffect(() => {
        if (!without || hiding || !place) return;
        mapOverlays.setKey("me", [
            {
                type: "point",
                id: "me",
                kind: "person",
                ...place,
                label: "You",
                player: { names: [], you: true },
                onMove: (lat, lng) => handPlace.set({ lat, lng }),
            },
        ]);
        return () => mapOverlays.setKey("me", undefined);
    }, [without, place, hiding]);
};

export const MyPlaceMarker = () => {
    useMyPlace();
    return null;
};

/** From a switch: a seeker says where they are at once. */
export const setNoGps = (on: boolean) => {
    noGps.set(on);
    if (on && !hider.get().enabled && !handPlace.get()) placeMe();
};
