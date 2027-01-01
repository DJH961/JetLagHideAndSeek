/** In the list on top: a pause or rest which is on, or a rest soon to come. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import { CirclePause, Coffee } from "@/components/icons";
import { cutRest, extendRest, resumeGame } from "@/lib/game/clock";
import { gameNow, second } from "@/lib/game/ledger";
import {
    formatClock,
    type GameClock,
    pauseAt,
    type Span,
} from "@/lib/game/model";
import { nextRest, timeText } from "@/lib/game/rests";
import { hider } from "@/lib/hider";
import { RANK } from "@/lib/topItems";

import { Line, lineAction } from "./Line";
import { Top } from "./Top";

const SOON_MS = 15 * 60_000;

/** Counts for everybody, so the first tap only asks. */
const Sure = ({ label, onSure }: { label: string; onSure: () => void }) => {
    const [sure, setSure] = useState(false);
    return (
        <button
            type="button"
            className={lineAction}
            onClick={() => {
                setSure(!sure);
                if (sure) onSure();
            }}
            onBlur={() => setSure(false)}
        >
            {sure ? "Yes, for all" : label}
        </button>
    );
};

const titleOf = ({ kind, by, planned }: Span) =>
    kind === "move"
        ? "New zone"
        : `${kind === "rest" ? "Rest" : "Paused"}${by && !planned ? ` by ${by}` : ""}`;

export const StandstillBar = ({ clock }: { clock: GameClock }) => {
    useStore(second);
    const hiding = useStore(hider).enabled;
    const now = gameNow();
    if (clock.foundAt !== null) return null;
    const pause = pauseAt(clock, now);
    const moving = pause?.kind === "move";
    const next = nextRest(clock, now);
    // Seekers have the line which says that they are frozen
    if (moving && !hiding) return null;
    if (!pause && !(next && next.from - now <= SOON_MS)) return null;
    const rest = !pause || pause.kind === "rest";
    const Icon = rest ? Coffee : CirclePause;
    const text = pause
        ? rest
            ? "Rest"
            : moving
              ? "New zone"
              : "Paused"
        : "Rest soon";
    // Up while it is open, else down to its end
    const end = formatClock(
        pause && !pause.to ? now - pause.from : (pause?.to ?? next!.from) - now,
    );
    const resume = pause && (
        <Sure
            key="resume"
            label={rest ? "End rest" : moving ? "We are hidden" : "Resume"}
            onSure={resumeGame}
        />
    );
    return (
        <>
            <Top
                id="standstill"
                rank={pause ? RANK.standstill : RANK.restSoon}
                Icon={Icon}
                text={text}
                end={end}
                about={[text]}
            />
            <Line
                id="standstill"
                Icon={Icon}
                title={pause ? titleOf(pause) : "Rest soon"}
                detail={
                    !pause
                        ? `Until ${timeText(next!.to!)}, for everybody`
                        : rest
                          ? pause.planned
                              ? `Until ${timeText(pause.to!)}. No planning`
                              : "No asking, answering or planning"
                          : moving
                            ? "Choose your new station"
                            : "No asking or answering"
                }
                end={end}
                action={
                    pause ? (
                        !pause.planned && resume
                    ) : (
                        <Sure
                            key={next!.id}
                            label="Skip"
                            onSure={() => cutRest(next!.id!)}
                        />
                    )
                }
            >
                {pause?.planned && (
                    <>
                        <button
                            type="button"
                            className={lineAction}
                            onClick={() => extendRest(15)}
                        >
                            15 min longer
                        </button>
                        {resume}
                    </>
                )}
            </Line>
        </>
    );
};
