import { useStore } from "@nanostores/react";

import { boxClass, checkClass } from "@/components/hider/styles";
import { Note } from "@/components/share/parts";
import { setHouseRules } from "@/lib/game/clock";
import { houseRules } from "@/lib/game/ledger";
import type { HouseRules as Rules } from "@/lib/game/model";
import { room } from "@/lib/share/roomSession";

const VETO: [Rules["veto"], string, string][] = [
    ["block", "Blocked for the round", "A vetoed question is gone. Our rule."],
    [
        "again",
        "Can be asked again",
        "At double cost, as the rulebook has it.",
    ],
];

/** What the players agree on, for the settings. */
export const HouseRules = () => {
    const rules = useStore(houseRules);
    const inRoom = !!useStore(room);
    return (
        <fieldset className="flex flex-col gap-1">
            <legend className="text-[15px] font-semibold">
                After a veto the question is
            </legend>
            {VETO.map(([veto, name, line]) => (
                <label key={veto} className={checkClass}>
                    <input
                        type="radio"
                        name="veto-rule"
                        className={boxClass}
                        checked={rules.veto === veto}
                        onChange={() => setHouseRules({ ...rules, veto })}
                    />
                    <span className="flex flex-col py-1">
                        {name}
                        <span className="text-[13px] text-muted-foreground">
                            {line}
                        </span>
                    </span>
                </label>
            ))}
            {inRoom && <Note>This applies to everybody in the room.</Note>}
        </fieldset>
    );
};
