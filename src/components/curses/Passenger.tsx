/** Curse of the Passenger Princess: who it is, and what they see meanwhile. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import { actionClass, inputClass } from "@/components/hider/styles";
import { Ban, ChevronRight, Hourglass } from "@/components/icons";
import { Note } from "@/components/share/parts";
import { isSpent } from "@/lib/game/curseEffects";
import { openCurses, openedCurse } from "@/lib/game/curses";
import { gameClock, gameNow, second } from "@/lib/game/ledger";
import { type Curse, endOf, formatClock, isActive } from "@/lib/game/model";
import {
    blockedBy,
    canChoose,
    choosePassenger,
    leavePassenger,
    PASSENGER,
} from "@/lib/game/passenger";
import { type Player, players } from "@/lib/share/gameRoom";

const useSeekers = () => useStore(players).filter((p) => p.role === "seeker");

/** For hiders, before playing it. */
export const PassengerCast = ({
    value,
    onChange,
}: {
    value: string;
    onChange: (seeker: Player | undefined) => void;
}) => {
    const seekers = useSeekers();
    if (!canChoose(seekers)) {
        return (
            <Note>
                Not for a seeker alone. Only one uses the app here, so no phone
                gets blocked.
            </Note>
        );
    }
    return (
        <>
            <select
                className={inputClass}
                aria-label="Who is the passenger"
                value={value}
                onChange={(e) =>
                    onChange(seekers.find((p) => p.clientId === e.target.value))
                }
            >
                <option value="">Choose the seeker</option>
                {seekers.map((p) => (
                    <option key={p.clientId} value={p.clientId}>
                        {p.name || "Seeker"}
                    </option>
                ))}
            </select>
            <Note>
                The app is blocked on their phone until it is over. Without a
                choice the seekers choose.
            </Note>
        </>
    );
};

/** Who it is, or for seekers the choice if the hiders left it to them. */
export const PassengerStatus = ({ curse }: { curse: Curse }) => {
    const seekers = useSeekers();
    if (curse.card !== PASSENGER) return null;
    if (curse.passenger) {
        const { name, leftAt } = curse.passenger;
        return (
            <p role="status" className="text-[17px] font-semibold">
                {leftAt
                    ? `${name} uses the app again, for an emergency.`
                    : `${name} is the passenger. The app is blocked on that phone.`}
            </p>
        );
    }
    if (!canChoose(seekers)) return null;
    return (
        <>
            <p className="text-[15px] font-semibold">
                Who is the passenger? The app is blocked on that phone.
            </p>
            <div className="grid grid-cols-2 gap-2">
                {seekers.map((p) => (
                    <button
                        key={p.clientId}
                        type="button"
                        className={`${actionClass} min-w-0`}
                        onClick={() => choosePassenger(curse.id, p)}
                    >
                        <span className="truncate">{p.name || "Seeker"}</span>
                    </button>
                ))}
            </div>
        </>
    );
};

/** Instead of map and panels, on the phone of the passenger. */
export const PassengerScreen = () => {
    const curse = useStore(blockedBy);
    const clock = useStore(gameClock);
    const now = useStore(second) || gameNow();
    const all = useStore(openCurses);
    const [sure, setSure] = useState(false);
    if (!curse) return null;
    const pauses = clock?.pauses;
    const left = endOf(curse, pauses) - now;
    const others = all.filter(
        (c) => c.id !== curse.id && isActive(c, now, pauses) && !isSpent(c),
    );
    return (
        <section
            aria-label="Passenger Princess"
            className="absolute inset-0 z-[1100] flex overflow-y-auto bg-background p-4 text-foreground"
        >
            <div className="m-auto flex w-full max-w-md flex-col gap-4">
                <Ban aria-hidden className="mx-auto size-10" />
                <h2 className="break-words text-center text-[24px] font-bold leading-tight">
                    You are the passenger
                </h2>
                <p
                    role="timer"
                    className="flex items-center justify-center gap-2 text-center text-[44px] font-black leading-none tabular-nums"
                >
                    <Hourglass aria-hidden className="size-7" />
                    {Number.isFinite(left) ? formatClock(left) : "Paused"}
                </p>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-[17px]">
                    <li>Do not carry your own things.</li>
                    <li>No research and no maps.</li>
                    <li>Say nothing about the game.</li>
                </ul>
                <p className="text-[15px]">
                    Your location is still shared. The app comes back by itself.
                </p>
                {others.length > 0 && (
                    <div>
                        <p className="text-[13px] text-muted-foreground">
                            If they tell you to help with a curse:
                        </p>
                        <ul className="flex flex-col divide-y divide-border border-y border-border">
                            {others.map((c) => (
                                <li key={c.id}>
                                    <button
                                        type="button"
                                        className="flex min-h-12 w-full items-center gap-2 text-left text-[15px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                                        onClick={() => openedCurse.set(c.id)}
                                    >
                                        <span className="min-w-0 flex-1 truncate">
                                            {c.name}
                                        </span>
                                        <ChevronRight
                                            aria-hidden
                                            className="size-4 shrink-0"
                                        />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
                {sure ? (
                    <>
                        <p className="text-[15px] font-semibold">
                            Only for an emergency. All others are told.
                        </p>
                        <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => setSure(false)}
                            >
                                Stay
                            </button>
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => leavePassenger(curse)}
                            >
                                Open the app
                            </button>
                        </div>
                    </>
                ) : (
                    <button
                        type="button"
                        className="min-h-11 text-[13px] underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => setSure(true)}
                    >
                        Emergency
                    </button>
                )}
            </div>
        </section>
    );
};
