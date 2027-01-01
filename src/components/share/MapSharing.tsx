import { useStore } from "@nanostores/react";
import { toast } from "react-toastify";

import { pairedClass } from "@/components/hider/styles";
import { GitCompare, Undo2 } from "@/components/icons";
import { Heading } from "@/components/tabs/parts";
import { Button } from "@/components/ui/button";
import { isLocked } from "@/lib/game/ledger";
import { comparedMap, showComparison } from "@/lib/share/compareSession";
import { mapBackup, undoReplace } from "@/lib/share/mapState";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { OpenLink } from "./OpenLink";
import { Note } from "./parts";
import { ShareMyMap } from "./ShareMyMap";

/** Passing the map on and opening links, without a live room. */
export const MapSharing = () => {
    const $compared = useStore(comparedMap);
    const $backup = useStore(mapBackup);
    const $room = useStore(room);
    return (
        <>
            <Heading>Send my map</Heading>
            <ShareMyMap />
            <Heading>Open a map or a room</Heading>
            <div className="mx-2 flex flex-col gap-1">
                <OpenLink />
            </div>
            {($compared || $backup) && (
                <div className={cn(pairedClass, "mx-2 gap-1")}>
                    {$compared && (
                        <Button
                            type="button"
                            variant="outline"
                            className="h-auto min-h-11 whitespace-normal"
                            onClick={showComparison}
                        >
                            <GitCompare aria-hidden />
                            Show comparison
                        </Button>
                    )}
                    {$backup && (
                        <Button
                            type="button"
                            variant="outline"
                            className="h-auto min-h-11 whitespace-normal"
                            onClick={() => {
                                if (isLocked.get()) {
                                    toast.error(
                                        "That would replace this game's questions. Restore it after the round.",
                                    );
                                } else if (undoReplace()) {
                                    toast.success("Your map is back.");
                                }
                            }}
                        >
                            <Undo2 aria-hidden />
                            Restore my previous map
                        </Button>
                    )}
                    {$backup && $room && (
                        <Note>Restoring it leaves the live room.</Note>
                    )}
                </div>
            )}
        </>
    );
};
