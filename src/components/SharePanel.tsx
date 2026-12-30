import { useStore } from "@nanostores/react";
import { useEffect } from "react";

import {
    comparedMap,
    comparing,
    watchComparison,
} from "@/lib/share/compareSession";
import { SHARE_API_URL } from "@/lib/share/config";
import { openAddress } from "@/lib/share/incoming";
import { startRoomLoop, stopRoomLoop } from "@/lib/share/roomSession";

import { CompareView } from "./share/CompareView";
import { IncomingSheet } from "./share/IncomingSheet";
import { MapSharing } from "./share/MapSharing";
import { Section } from "./share/parts";
import { RoomSection } from "./share/RoomSection";

export const SharePanel = () => {
    const $compared = useStore(comparedMap);
    const $comparing = useStore(comparing);

    const pages = SHARE_API_URL && !($comparing && $compared);
    return (
        <div data-tutorial-id="share-panel" className="h-full">
            {pages ? (
                <RoomSection />
            ) : (
                // Tight, since the half sheet is low
                <div className="flex flex-col gap-2 p-3 pt-2 text-foreground">
                    {$comparing && $compared ? (
                        <CompareView />
                    ) : (
                        <Section title="Share a map">
                            <MapSharing />
                        </Section>
                    )}
                </div>
            )}
        </div>
    );
};

/** Always mounted: opens links and keeps the room and comparison current. */
export const LinkOpener = () => {
    useEffect(() => {
        startRoomLoop();
        const stopWatching = watchComparison();
        openAddress();
        window.addEventListener("hashchange", openAddress);
        return () => {
            window.removeEventListener("hashchange", openAddress);
            stopWatching();
            stopRoomLoop();
        };
    }, []);
    return <IncomingSheet />;
};
