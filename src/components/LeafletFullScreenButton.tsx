import { Maximize, Minimize } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

export const LeafletFullScreenButton = () => {
    const [isFullScreen, setIsFullScreen] = useState(false);

    useEffect(() => {
        const update = () => setIsFullScreen(!!document.fullscreenElement);
        document.addEventListener("fullscreenchange", update);
        return () => document.removeEventListener("fullscreenchange", update);
    }, []);

    // iPhones cannot make part of a page fullscreen
    if (!document.fullscreenEnabled) return null;

    const Icon = isFullScreen ? Minimize : Maximize;

    return (
        <button
            type="button"
            aria-label={isFullScreen ? "Leave fullscreen" : "Fullscreen map"}
            className={cn(
                "leaflet-full-screen-specific-name flex size-11 cursor-pointer items-center justify-center rounded-md border border-input bg-card text-foreground shadow-md hover:bg-accent",
                // The way out always stays
                !isFullScreen && "jl-fullscreen",
            )}
            onClick={() => {
                if (document.fullscreenElement) {
                    document.exitFullscreen();
                } else {
                    document
                        .querySelector("#map-modal-dialog-container-leaflet")
                        ?.requestFullscreen();
                }
            }}
        >
            <Icon className="size-5" aria-hidden />
        </button>
    );
};
