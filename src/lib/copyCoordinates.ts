import { toast } from "react-toastify";

import { coordinatesText, type MapsPoint } from "@/lib/googleMaps";

/** In the form which Google Maps finds and our own fields read. */
export const copyCoordinates = (at: MapsPoint) => {
    if (!navigator?.clipboard) {
        toast.error("This browser cannot copy to the clipboard");
        return;
    }
    toast.promise(
        navigator.clipboard.writeText(coordinatesText(at)),
        {
            pending: "Copying…",
            success: "Coordinates copied",
            error: "Could not copy the coordinates",
        },
        { autoClose: 1000 },
    );
};
