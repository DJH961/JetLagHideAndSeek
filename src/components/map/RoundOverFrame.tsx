/** A calm frame in the hiders' colour and a label: a finished round. */
import { useStore } from "@nanostores/react";

import { peopleOf, useStrip } from "@/components/people/Plate";
import { Portraits } from "@/components/people/Portrait";
import { gameClock } from "@/lib/game/ledger";
import type { GameClock } from "@/lib/game/model";

const Frame = ({ clock }: { clock: GameClock }) => {
    const people = peopleOf({
        team: clock.team,
        names: clock.hiders.map((h) => h.name).filter(Boolean),
    });
    const strip = useStrip(people);
    return (
        <div
            className="pointer-events-none absolute inset-0 z-[1000]"
            role="status"
        >
            <span
                aria-hidden
                className="absolute inset-0 border-[6px]"
                style={{ borderImage: `${strip} 1` }}
            />
            <span
                aria-hidden
                className="absolute inset-[6px] border-2 border-white"
            />
            <span className="absolute left-3 top-[calc(env(safe-area-inset-top)+104px)] flex items-center overflow-hidden rounded-[5px] bg-white dark:bg-[#e9eaeb] text-[#1f2e3e] shadow-md">
                <Portraits names={people} className="size-9" />
                <span className="px-2.5 font-show text-[13px]">Round over</span>
            </span>
        </div>
    );
};

export const RoundOver = () => {
    const clock = useStore(gameClock);
    return clock && clock.foundAt !== null ? <Frame clock={clock} /> : null;
};
