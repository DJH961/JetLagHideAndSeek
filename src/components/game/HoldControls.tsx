import { useStore } from "@nanostores/react";
import { Sparkles } from "lucide-react";
import { useState } from "react";

import { PlayCurse } from "@/components/curses/PlayCurse";
import { actionClass } from "@/components/hider/styles";
import { gameClock } from "@/lib/game/ledger";
import { room } from "@/lib/share/roomSession";

/** For hiders: play a curse. What is on is shown in the line on top. */
export const HoldControls = () => {
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const [open, setOpen] = useState(false);
    if ((!inRoom && !clock) || clock?.foundAt != null) return null;

    return (
        <>
            <button
                type="button"
                className={actionClass}
                onClick={() => setOpen(true)}
            >
                <Sparkles className="size-4 shrink-0" aria-hidden />
                Play a curse
            </button>
            {open && <PlayCurse onClose={() => setOpen(false)} />}
        </>
    );
};
