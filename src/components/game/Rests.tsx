/** Rests at fixed times of the day, for the set-up and the house rules. */
import { useStore } from "@nanostores/react";
import { Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";

import { inputClass, primaryClass } from "@/components/hider/styles";
import { houseRules } from "@/lib/game/ledger";
import { packsHere } from "@/lib/game/localCurses";
import type { HouseRules, Rest } from "@/lib/game/model";
import { requestRules } from "@/lib/game/requests";
import { isRest, MAX_RESTS, REST_ZONE, restText } from "@/lib/game/rests";
import { cn } from "@/lib/utils";

/** "12:30 to 13:15, 18:00 to 19:00". */
export const restsText = ({ rests }: HouseRules) =>
    rests?.map(restText).join(", ") || "None planned";

const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const Rests = () => {
    const rests = useStore(houseRules).rests ?? [];
    const [from, setFrom] = useState("");
    const [to, setTo] = useState("");
    // The area's own time, else this phone's; all others use what is stored
    const zone = useStore(packsHere).find((x) => x.timeZone)?.timeZone;
    const next: Rest = { from, to, zone: zone || here() || REST_ZONE };
    const known = rests.some((r) => r.from === from && r.to === to);
    const full = rests.length >= MAX_RESTS;
    const add = (event: FormEvent) => {
        event.preventDefault();
        if (!isRest(next) || known || full) return;
        requestRules(
            {
                rests: [...rests, next].sort((a, b) =>
                    a.from.localeCompare(b.from),
                ),
            },
            `Add a rest: ${restText(next)}`,
        );
        setFrom("");
        setTo("");
    };
    const time = (
        label: string,
        value: string,
        onChange: (value: string) => void,
    ) => (
        <label className="min-w-0 flex-1 text-[13px] text-muted-foreground">
            {label}
            <input
                type="time"
                className={cn(inputClass, "px-2")}
                value={value}
                onChange={(e) => onChange(e.target.value)}
            />
        </label>
    );
    return (
        <div className="flex flex-col gap-1 py-2">
            <p className="text-[13px] text-muted-foreground">
                Every day at this time the game stands still by itself: nobody
                asks, answers or plans.
            </p>
            {rests.map((rest) => (
                <div
                    key={restText(rest)}
                    className="flex min-h-11 items-center gap-2"
                >
                    <span className="min-w-0 flex-1 text-[15px] tabular-nums">
                        {restText(rest)}
                        {rest.to < rest.from && " the next day"}
                    </span>
                    <button
                        type="button"
                        aria-label={`Remove the rest ${restText(rest)}`}
                        className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() =>
                            requestRules(
                                { rests: rests.filter((r) => r !== rest) },
                                `No rest: ${restText(rest)}`,
                            )
                        }
                    >
                        <Trash2 aria-hidden className="size-4" />
                    </button>
                </div>
            ))}
            {!full && (
                <form className="flex items-end gap-2" onSubmit={add}>
                    {time("From", from, setFrom)}
                    {time("To", to, setTo)}
                    <button
                        type="submit"
                        aria-label="Add rest"
                        className={cn(primaryClass, "shrink-0")}
                        disabled={!isRest(next) || known}
                    >
                        <Plus aria-hidden className="size-4" />
                    </button>
                </form>
            )}
        </div>
    );
};
