/** Asking the seekers for another hiding place, or playing the Move card. */
import { useStore } from "@nanostores/react";
import { type ReactNode, useState } from "react";

import { Move } from "@/components/curses/Powerups";
import { held } from "@/components/deck/held";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
    cardFor,
    dealtBy,
    deckNow,
    kindOf,
    usesDeck,
} from "@/lib/game/hiderDeck";
import { gameClock } from "@/lib/game/ledger";
import { playMove, requestZone, withdrawRequest } from "@/lib/game/requests";
import { hider, runningEndgame } from "@/lib/hider";
import {
    openZoneRequest,
    setZoneAgreed,
    type ZoneState,
} from "@/lib/hiderController";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { actionClass } from "./styles";

type Place = "zone" | "spot";

const Confirm = ({
    trigger,
    title,
    action,
    onConfirm,
    children,
}: {
    trigger: string;
    title: string;
    action: string;
    onConfirm: () => void;
    children: ReactNode;
}) => (
    <AlertDialog>
        <AlertDialogTrigger className={cn(actionClass, "shrink-0")}>
            {trigger}
        </AlertDialogTrigger>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>{title}</AlertDialogTitle>
                <AlertDialogDescription>{children}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel className="h-11">Cancel</AlertDialogCancel>
                <AlertDialogAction className="h-11" onClick={onConfirm}>
                    {action}
                </AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
    </AlertDialog>
);

/** The seekers learn that the hider asks, and nothing else. */
export function AskToMove({
    what,
    state,
    onAgreed,
}: {
    what: Place;
    state: ZoneState;
    /** Without a room, where the players talk. */
    onAgreed?: () => void;
}) {
    const inRoom = !!useStore(room);
    if (state === "asked") {
        return (
            <button
                type="button"
                className={cn(actionClass, "shrink-0")}
                onClick={() => {
                    const open = openZoneRequest();
                    if (open) withdrawRequest(open.id);
                }}
            >
                Withdraw
            </button>
        );
    }
    return inRoom ? (
        <Confirm
            trigger={`Ask to change ${what}`}
            title={`Ask to change your ${what}?`}
            action="Ask"
            onConfirm={requestZone}
        >
            The seekers only see that you ask to change your hiding place: not
            whether it is the zone or the spot, nor where you are or want to go.
        </Confirm>
    ) : (
        <Confirm
            trigger="Change"
            title="Did the seekers agree?"
            action="They agreed"
            onConfirm={() => {
                setZoneAgreed(true);
                onAgreed?.();
            }}
        >
            Your {what} only changes if the seekers agree. Ask to change your
            hiding place, and don&apos;t tell them which part of it, or where.
        </Confirm>
    );
}

/** With the deck in the app, the card has to be in the hand. */
const FromHand = () => {
    const card = cardFor(useStore(deckNow)?.hand ?? [], "move");
    if (!card) return null;
    return (
        <button
            type="button"
            className={cn(actionClass, "shrink-0")}
            onClick={() => held.set({ card, as: kindOf(card) })}
        >
            Play Move card
        </button>
    );
};

export const PlayMove = () => {
    const dealt = useStore(usesDeck);
    const other = useStore(dealtBy);
    // On the phone which has the cards
    if (other !== null) return null;
    return dealt ? <FromHand /> : <AskedMove />;
};

const AskedMove = () => (
    <Confirm
        trigger="Play Move card"
        title="Play your Move card?"
        action="Play it"
        onConfirm={playMove}
    >
        You may then change your zone or your spot once. The seekers are told
        that you played it. By the rules: discard your hand, tell them your old
        station and pause the game until you are there. It is not meant for the
        endgame.
    </Confirm>
);

/** With a clock the app stops it and tells the station; see `move.ts`. */
export const MoveCard = () => {
    const clock = useStore(gameClock);
    const endgame = !!runningEndgame(useStore(hider));
    const [open, setOpen] = useState(false);
    const dealt = useStore(usesDeck);
    const other = useStore(dealtBy);
    if (dealt || other !== null || !clock || endgame) return <PlayMove />;
    const close = () => setOpen(false);
    return (
        <>
            <button
                type="button"
                className={cn(actionClass, "shrink-0")}
                onClick={() => setOpen(true)}
            >
                Play Move card
            </button>
            {open && <Move onBack={close} onClose={close} />}
        </>
    );
};

const STATES: Record<Exclude<ZoneState, "free" | "locked">, string> = {
    agreed: "You may move once: to another zone or another spot.",
    asked: "Waiting for the seekers to agree to another hiding place.",
    declined: "The seekers said no to another hiding place.",
};

/** How things stand, in a line. */
export const MoveStatus = ({
    state,
    locked,
}: {
    state: ZoneState;
    /** While nothing was asked for. */
    locked: string;
}) =>
    state === "free" ? null : (
        <p className="text-[13px]" role="status">
            {state === "locked" ? locked : STATES[state]}
        </p>
    );
