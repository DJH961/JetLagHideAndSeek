/** Asks before the role changes; opened from the map and from Players. */
import { useStore } from "@nanostores/react";

import { panel, panelSize } from "@/lib/appearance";
import { switchLoses } from "@/lib/game/clearing";
import { savedResult } from "@/lib/game/clock";
import { raiseFlag } from "@/lib/game/flags";
import { newRound } from "@/lib/game/flow";
import { gameClock, results } from "@/lib/game/ledger";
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
import { Button } from "./ui/button";

/** On one phone with something to lose: start fresh, or keep it all. */
export const SwitchAsk = ({
    open,
    onOpenChange,
    onChoose,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onChoose: (fresh: boolean) => void;
}) => {
    const { enabled } = useStore(hider);
    const clock = useStore(gameClock);
    const unsaved = !savedResult(clock, useStore(results)) && !!clock;
    const other = enabled ? "seeker" : "hider";
    const choose = (fresh: boolean) => {
        onOpenChange(false);
        onChoose(fresh);
    };
    return (
        <AlertDialog open={open} onOpenChange={onOpenChange}>
            <AlertDialogContent className="pointer-events-auto">
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        Become a {other}. Start fresh?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        Start fresh clears the questions, photo questions and
                        drafts, curses, the clock and your station and hiding
                        spot.{" "}
                        {unsaved && "The time of this round is not saved. "}
                        The area, stations, house rules and saved results stay.
                        Keep everything only changes your role.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <div className="flex gap-2 [&>button]:h-auto [&>button]:min-h-11 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:whitespace-normal [&>button]:px-2">
                    <AlertDialogCancel className="mt-0">
                        Cancel
                    </AlertDialogCancel>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => choose(false)}
                    >
                        Keep everything
                    </Button>
                    <Button type="button" onClick={() => choose(true)}>
                        Start fresh
                    </Button>
                </div>
            </AlertDialogContent>
        </AlertDialog>
    );
};

export const RoleDialog = ({
    open,
    onOpenChange,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) => {
    const { enabled } = useStore(hider);
    const inRoom = !!useStore(room);
    const loses = useStore(switchLoses);
    const role = enabled ? "hider" : "seeker";
    const other = enabled ? "seeker" : "hider";

    const change = (fresh = false) => {
        if (fresh) newRound();
        // Told to the side which the player joins
        else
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

    if (!inRoom && loses) {
        return (
            <SwitchAsk
                open={open}
                onOpenChange={onOpenChange}
                onChoose={change}
            />
        );
    }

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
                    <AlertDialogAction
                        className="h-11"
                        onClick={() => change()}
                    >
                        Become a {other}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
};
