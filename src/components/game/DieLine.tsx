/** What the die of a curse did to a question; a real die can say otherwise. */
import { useStore } from "@nanostores/react";
import { useState } from "react";
import { toast } from "react-toastify";

import { DieInput, Face } from "@/components/curses/Die";
import { actionClass } from "@/components/hider/styles";
import { dieFixLeft, rollsFor, setDie } from "@/lib/game/curseEffects";
import { asks, gameNow, records, second } from "@/lib/game/ledger";
import { room } from "@/lib/share/roomSession";

const RESULT = { veto: "vetoed", randomize: "randomized" };

export const DieLine = ({ askKey }: { askKey: number }) => {
    useStore(records);
    useStore(asks);
    const now = useStore(second) || gameNow();
    const [entering, setEntering] = useState<string | null>(null);
    const left = Math.ceil(dieFixLeft(askKey, now) / 1000);
    return rollsFor(askKey).map(({ curse, value, outcome, typed }) => (
        <div key={curse.id} className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
                <Face value={value} />
                <p className="min-w-0 flex-1 break-words text-[13px]">
                    <span className="block text-[15px] font-semibold">
                        {curse.name}: {value},{" "}
                        {outcome ? RESULT[outcome] : "stays"}
                    </span>
                    {typed
                        ? `Entered by ${typed.name ?? "you"}`
                        : "Rolled by the app"}
                </p>
                {left > 0 && entering !== curse.id && (
                    <button
                        type="button"
                        className={`${actionClass} shrink-0`}
                        onClick={() => setEntering(curse.id)}
                    >
                        <span className="tabular-nums">Real die, {left} s</span>
                    </button>
                )}
            </div>
            {left > 0 && entering === curse.id && (
                <DieInput
                    label="What did your die show?"
                    onPick={(picked) => {
                        setDie(askKey, curse.id, picked, room.get()?.name);
                        setEntering(null);
                        // It said what the app had rolled
                        toast.dismiss(`roll-${curse.id}-${askKey}`);
                    }}
                />
            )}
        </div>
    ));
};
