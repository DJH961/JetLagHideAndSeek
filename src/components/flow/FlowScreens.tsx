/** Full screens of a game in order: kick-off, the end, what is next. */
import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import { primaryClass } from "@/components/hider/styles";
import { ClipboardCheck } from "@/components/icons";
import { savedResult } from "@/lib/game/clock";
import {
    endKey,
    endScreen,
    finalScreen,
    seenFlow,
    setupKey,
    setupNow,
    setupScreen,
    startSetupSync,
} from "@/lib/game/flow";
import {
    gameClock,
    gameNow,
    gameOver,
    results,
    roundPlan,
} from "@/lib/game/ledger";
import { type GameClock, phaseOf } from "@/lib/game/model";
import { startSetupPage } from "@/lib/game/setupPage";
import { roundNews } from "@/lib/share/gameEvents";
import { room } from "@/lib/share/roomSession";
import { followStartValues } from "@/lib/startValues";
import { cn } from "@/lib/utils";

import { EndScreen } from "./EndScreen";
import { FinalScreen } from "./FinalScreen";
import { Kickoff } from "./Kickoff";

/** A phone which opens later than this has missed the start. */
const KICKOFF_MS = 2 * 60_000;

export const FlowScreens = () => {
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const plan = useStore(roundPlan);
    const what = useStore(setupNow);
    const seen = useStore(seenFlow);
    const setup = useStore(setupScreen);
    const end = useStore(endScreen);
    const news = useStore(roundNews);
    const over = useStore(gameOver);
    const final = useStore(finalScreen);
    const saved = !!savedResult(clock, useStore(results));
    const [kickoff, setKickoff] = useState<GameClock | null>(null);

    useEffect(startSetupSync, []);
    useEffect(followStartValues, []);
    useEffect(startSetupPage, []);

    const fresh =
        inRoom &&
        !!clock &&
        phaseOf(clock, gameNow()) === "hiding" &&
        gameNow() - clock.hidingFrom < KICKOFF_MS &&
        seen.kickoff !== clock.hidingFrom;
    useEffect(() => {
        if (fresh) setKickoff(clock);
    }, [fresh, clock]);

    // Everyone sees the set-up once somebody chose who hides
    const offer =
        inRoom &&
        !clock &&
        !news &&
        !!plan?.hiders.length &&
        seen.setup !== setupKey(what, plan.hiders);
    useEffect(() => {
        if (offer && setup === "off") setupScreen.set("open");
    }, [offer, setup]);
    useEffect(() => {
        if (!inRoom) setupScreen.set("off");
    }, [inRoom]);

    // Not over a round which another phone has just started
    if (
        over &&
        (!clock || clock.foundAt !== null) &&
        (final || seen.over !== over.at)
    ) {
        return <FinalScreen />;
    }
    if (clock && clock.foundAt !== null) {
        const open = end !== "off" || seen.end !== endKey(clock.foundAt, saved);
        return open ? <EndScreen key={clock.foundAt} clock={clock} /> : null;
    }
    if (kickoff && clock?.hidingFrom === kickoff.hidingFrom) {
        return <Kickoff clock={clock} onClose={() => setKickoff(null)} />;
    }
    if (!inRoom || clock) return null;
    return setup === "closed" ? (
        <button
            type="button"
            className={cn(
                primaryClass,
                "fixed bottom-[calc(env(safe-area-inset-bottom)+4.25rem)] left-1/2 z-[1100] -translate-x-1/2 whitespace-nowrap rounded-full px-5 shadow-lg",
            )}
            onClick={() => setupScreen.set("open")}
        >
            <ClipboardCheck aria-hidden className="size-4" />
            Back to set-up
        </button>
    ) : null;
};
