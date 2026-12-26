import { useStore } from "@nanostores/react";
import { GitCompare, Undo2 } from "lucide-react";
import { useEffect } from "react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button";
import {
    comparedMap,
    comparing,
    showComparison,
    watchComparison,
} from "@/lib/share/compareSession";
import { SHARE_API_URL } from "@/lib/share/config";
import { openAddress } from "@/lib/share/incoming";
import { mapBackup, undoReplace } from "@/lib/share/mapState";
import { room, startRoomLoop, stopRoomLoop } from "@/lib/share/roomSession";

import { CompareView } from "./share/CompareView";
import { IncomingSheet } from "./share/IncomingSheet";
import { OpenLink } from "./share/OpenLink";
import { Note, Section } from "./share/parts";
import { RoomSection } from "./share/RoomSection";
import { ShareMyMap } from "./share/ShareMyMap";

export { RoomBadge } from "./share/RoomBadge";

export const SharePanel = () => {
    const $compared = useStore(comparedMap);
    const $comparing = useStore(comparing);
    const $backup = useStore(mapBackup);
    const $room = useStore(room);

    return (
        <div
            data-tutorial-id="share-panel"
            className="flex flex-col gap-4 p-4 text-foreground"
        >
            {$comparing && $compared ? (
                <CompareView />
            ) : (
                <>
                    {SHARE_API_URL && <RoomSection />}
                    <Section title="Share a map without a room">
                        <ShareMyMap />
                        {$compared && (
                            <Button
                                type="button"
                                variant="outline"
                                className="h-11"
                                onClick={showComparison}
                            >
                                <GitCompare aria-hidden />
                                Show comparison
                            </Button>
                        )}
                        <h3 className="text-[15px] font-semibold">
                            Open a link
                        </h3>
                        <OpenLink />
                        {$backup && (
                            <>
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="h-11"
                                    onClick={() => {
                                        if (undoReplace()) {
                                            toast.success("Your map is back.");
                                        }
                                    }}
                                >
                                    <Undo2 aria-hidden />
                                    Undo: restore my previous map
                                </Button>
                                {$room && (
                                    <Note>
                                        Restoring it leaves the live room.
                                    </Note>
                                )}
                            </>
                        )}
                    </Section>
                </>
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
