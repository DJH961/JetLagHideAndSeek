/** Asks before the role changes; opened from the map and from Players. */
import { useStore } from "@nanostores/react";

import { panel, panelSize } from "@/lib/appearance";
import { raiseFlag } from "@/lib/game/flags";
import { hider } from "@/lib/hider";
import { setHiderEnabled } from "@/lib/hiderController";
import { room } from "@/lib/share/roomSession";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "./ui/alert-dialog";

export const RoleDialog = ({
    open,
    onOpenChange,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) => {
    const { enabled } = useStore(hider);
    const inRoom = !!useStore(room);
    const role = enabled ? "hider" : "seeker";
    const other = enabled ? "seeker" : "hider";

    const change = () => {
        // Told to the side which the player joins
        raiseFlag(`role-${room.get()?.clientId}`, {
            title: `${room.get()?.name || "A player"} is a ${other} now`,
            detail: "Changed during the round",
            side: enabled ? "hiders" : "seekers",
        });
        setHiderEnabled(!enabled);
        if (enabled) return;
        panelSize.set("half");
        panel.set("hider");
    };

    return (
        <AlertDialog open={open} onOpenChange={onOpenChange}>
            <AlertDialogContent className="pointer-events-auto">
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        You are a {role}. Become a {other}?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {inRoom
                            ? enabled
                                ? "The room is live. You would see the seekers' drafts, so only do this if you stop hiding."
                                : "The room is live. You would stop sharing your location and no longer see drafts."
                            : enabled
                              ? "Your station and spot stay saved on this phone."
                              : "You then choose your station and get the answer to every question."}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel className="h-11">
                        Stay a {role}
                    </AlertDialogCancel>
                    <AlertDialogAction className="h-11" onClick={change}>
                        Become a {other}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
};
