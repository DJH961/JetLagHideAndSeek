/** The map while the player plays without GPS: it is on, and where I am. */
import { useStore } from "@nanostores/react";
import { LocateOff } from "lucide-react";
import { useEffect } from "react";
import { toast } from "react-toastify";

import { UndoMessage } from "@/components/settings/mapFile";
import { handPlace, noGps } from "@/lib/gps";
import { hider } from "@/lib/hider";
import { mapOverlays } from "@/lib/mapOverlays";
import { placeMe } from "@/lib/placeMe";

import { MapButton } from "./MapButton";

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
                onMove: (lat, lng) => handPlace.set({ lat, lng }),
            },
        ]);
        return () => mapOverlays.setKey("me", undefined);
    }, [without, place, hiding]);
};

export const NoGpsButton = () => {
    useMyPlace();
    if (!useStore(noGps)) return null;
    return (
        <MapButton
            icon={LocateOff}
            label="Playing without GPS. Turn GPS on"
            text="No GPS"
            on
            onClick={() => {
                noGps.set(false);
                // One tap on the map, and maybe not meant: the place is kept
                toast.info(
                    <UndoMessage
                        text="GPS is on again"
                        undo={() => noGps.set(true)}
                    />,
                    { toastId: "no-gps", autoClose: 8000 },
                );
            }}
        />
    );
};

/** From a switch: a seeker says where they are at once. */
export const setNoGps = (on: boolean) => {
    noGps.set(on);
    if (on && !hider.get().enabled && !handPlace.get()) placeMe();
};
