/** For hiders: play a curse or a powerup. Curses on are in the line on top. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import { PlayCurse } from "@/components/curses/PlayCurse";
import { Powerups } from "@/components/curses/Powerups";
import { TimeTraps } from "@/components/curses/Traps";
import { Hand } from "@/components/deck/Hand";
import { actionClass, curseClass } from "@/components/hider/styles";
import { Skull, WandSparkles } from "@/components/icons";
import { Pair } from "@/components/tabs/parts";
import { cancelNext, playNow } from "@/lib/game/curses";
import { dealHere, dealtBy, usesDeck } from "@/lib/game/hiderDeck";
import { asks, curseNext, gameClock } from "@/lib/game/ledger";
import { resting } from "@/lib/game/resting";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

/** The curse which waits for the answer to be shown. */
const Waiting = () => {
    const next = useStore(curseNext);
    const list = useStore(asks);
    if (!next) return null;
    const gone = !list.some((a) => a.key === next.after);
    return (
        <section className="mx-2 flex shrink-0 items-center gap-2 rounded-md bg-curse px-3 py-2 text-curse-foreground">
            <Skull className="size-5 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1 break-words text-[13px]">
                <b className="block text-[15px] font-semibold">
                    {next.curse.name}
                </b>
                {gone
                    ? "The question was taken back"
                    : "Plays after the answer"}
            </p>
            {gone && (
                <button
                    type="button"
                    className={cn(actionClass, "shrink-0 px-2 text-[13px]")}
                    onClick={() => playNow(next)}
                >
                    Play now
                </button>
            )}
            <button
                type="button"
                className={cn(actionClass, "shrink-0 px-2 text-[13px]")}
                onClick={cancelNext}
            >
                Cancel
            </button>
        </section>
    );
};

const Traps = () => (
    <div className="px-4 empty:hidden">
        <TimeTraps />
    </div>
);

export const HoldControls = () => {
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const dealt = useStore(usesDeck);
    const other = useStore(dealtBy);
    const [open, setOpen] = useState<"curse" | "powerup" | null>(null);
    const rest = useStore(resting);
    if ((!inRoom && !clock) || clock?.foundAt != null) return null;

    if (other !== null) {
        return (
            <>
                <Waiting />
                <p className="px-4 text-[13px] text-muted-foreground">
                    {other || "Another hider"} has your cards in the app and
                    plays them there.
                </p>
                <button
                    type="button"
                    className={cn(actionClass, "mx-2")}
                    onClick={dealHere}
                >
                    Deal here instead, from a new deck
                </button>
                <Traps />
            </>
        );
    }

    // Curses and traps come from the hand then
    if (dealt) {
        return (
            <>
                <Waiting />
                <Hand />
                <Traps />
            </>
        );
    }

    return (
        <>
            <Waiting />
            <Pair className="mx-2">
                <button
                    type="button"
                    className={curseClass}
                    disabled={rest}
                    onClick={() => setOpen("curse")}
                >
                    <Skull className="size-4 shrink-0" aria-hidden />
                    Play a curse
                </button>
                <button
                    type="button"
                    className={actionClass}
                    disabled={rest}
                    onClick={() => setOpen("powerup")}
                >
                    <WandSparkles className="size-4 shrink-0" aria-hidden />
                    Powerup
                </button>
            </Pair>
            <Traps />
            {open === "curse" && <PlayCurse onClose={() => setOpen(null)} />}
            {open === "powerup" && <Powerups onClose={() => setOpen(null)} />}
        </>
    );
};
