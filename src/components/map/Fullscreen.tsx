/** Only the map on the screen: switched on in Settings, off on the map. */
import { useEffect, useState } from "react";

import { Maximize, Minimize } from "@/components/icons";
import { Row } from "@/components/tabs/parts";

import { MapButton, MapButtons } from "./MapButton";

const useFullscreen = () => {
    const [on, setOn] = useState(false);
    useEffect(() => {
        const update = () => setOn(!!document.fullscreenElement);
        update();
        document.addEventListener("fullscreenchange", update);
        return () => document.removeEventListener("fullscreenchange", update);
    }, []);
    return on;
};

export const LeaveFullscreen = () =>
    useFullscreen() ? (
        <MapButtons>
            <MapButton
                icon={Minimize}
                label="Leave fullscreen"
                text="Exit"
                onClick={() => void document.exitFullscreen()}
            />
        </MapButtons>
    ) : null;

export const FullscreenRow = () => {
    // iPhones cannot make part of a page fullscreen
    if (!document.fullscreenEnabled) return null;
    return (
        <Row
            icon={Maximize}
            title="Fullscreen map"
            hint="Exit on the map leads back"
            onClick={() =>
                void document
                    .querySelector("#map-modal-dialog-container-leaflet")
                    ?.requestFullscreen()
            }
        />
    );
};
