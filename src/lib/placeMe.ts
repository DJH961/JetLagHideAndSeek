/** A seeker without GPS says on the map where they are. */
import { panel } from "@/lib/appearance";
import { handPlace } from "@/lib/gps";
import { mapPick } from "@/lib/mapOverlays";

export const placeMe = () => {
    panel.set("map");
    mapPick.setKey("pick", {
        hint: handPlace.get()
            ? "Tap where you are now, or drag yourself"
            : "Tap where you are",
        onPick: (lat, lng) => {
            mapPick.setKey("pick", undefined);
            handPlace.set({ lat, lng });
        },
    });
};
