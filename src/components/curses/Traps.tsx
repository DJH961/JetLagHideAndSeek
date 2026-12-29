/** Time traps: laying them, the list both sides see, and going off. */
import { useStore } from "@nanostores/react";
import { ChevronRight, Timer, X } from "lucide-react";
import { atom } from "nanostores";
import { useEffect, useState } from "react";

import { Top } from "@/components/game/Top";
import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { stationOf, useStationList } from "@/components/hider/useStationList";
import { Note, Sheet } from "@/components/share/parts";
import { gameClock, gameNow, second } from "@/lib/game/ledger";
import { formatClock, type Trap } from "@/lib/game/model";
import {
    layTrap,
    removeTrap,
    springTrap,
    traps,
    trapsNear,
    trapWorth,
    undoTrap,
} from "@/lib/game/traps";
import { hider } from "@/lib/hider";
import { mapOverlays, type Overlay } from "@/lib/mapOverlays";
import { players } from "@/lib/share/gameRoom";
import { RANK } from "@/lib/topItems";
import { cn } from "@/lib/utils";

const small = "min-w-0 flex-1 px-2 text-[13px]";

const useNow = () => useStore(second) || gameNow();

const worthText = (trap: Trap, now: number) => {
    const { minutes, next, nextIn } = trapWorth(trap, now);
    return `Worth ${minutes} min, ${next} min in ${formatClock(nextIn)}`;
};

const Row = ({ trap, hiding }: { trap: Trap; hiding: boolean }) => {
    const now = useNow();
    useStore(gameClock);
    const [sure, setSure] = useState<"spring" | "remove" | null>(null);
    const sprung = trap.sprungAt !== undefined;
    const act = () => {
        if (sure === "spring") springTrap(trap.id);
        else if (sprung) undoTrap(trap.id);
        else removeTrap(trap.id);
        setSure(null);
    };
    return (
        <li className="flex flex-col gap-1 py-2">
            <p className="break-words text-[15px] font-semibold">
                {trap.station.name}
            </p>
            <p className="text-[13px] tabular-nums">
                {sprung
                    ? `Went off: +${trap.gained} min`
                    : worthText(trap, now)}
            </p>
            {sure ? (
                <div className="flex gap-2">
                    <button
                        type="button"
                        className={cn(primaryClass, small)}
                        onClick={act}
                    >
                        {sure === "spring"
                            ? `Yes, hiders get ${trapWorth(trap, now).minutes} min`
                            : sprung
                              ? "Yes, take the time back"
                              : "Yes, remove it"}
                    </button>
                    <button
                        type="button"
                        className={cn(actionClass, small)}
                        onClick={() => setSure(null)}
                    >
                        Cancel
                    </button>
                </div>
            ) : (
                (!sprung || hiding) && (
                    <div className="flex gap-2">
                        {!sprung && (
                            <button
                                type="button"
                                className={cn(actionClass, small)}
                                onClick={() => setSure("spring")}
                            >
                                {hiding ? "They" : "We"} visited or passed it
                            </button>
                        )}
                        {hiding && (
                            <button
                                type="button"
                                className={cn(
                                    actionClass,
                                    small,
                                    !sprung && "flex-none",
                                )}
                                onClick={() => setSure("remove")}
                            >
                                {sprung ? "Undo" : "Remove"}
                            </button>
                        )}
                    </div>
                )
            )}
        </li>
    );
};

/** Every trap of the round, for both sides. */
export const TimeTraps = () => {
    const list = useStore(traps);
    const hiding = useStore(hider).enabled;
    if (list.length === 0) return null;
    return (
        <section aria-label="Time traps">
            <h3 className="text-[13px] font-semibold text-muted-foreground">
                Time traps
            </h3>
            <ul className="flex flex-col divide-y divide-border">
                {list.map((trap) => (
                    <Row key={trap.id} trap={trap} hiding={hiding} />
                ))}
            </ul>
        </section>
    );
};

/** The seekers' line on top; a tap opens the traps. */
export const TrapLine = () => {
    const list = useStore(traps);
    const hiding = useStore(hider).enabled;
    const clock = useStore(gameClock);
    const now = useNow();
    const [open, setOpen] = useState(false);
    const lying = list.filter((t) => t.sprungAt === undefined);
    if (hiding || lying.length === 0 || clock?.foundAt != null) return null;
    return (
        <>
            <Top
                id="trap"
                rank={RANK.trap}
                Icon={Timer}
                text={
                    lying.length === 1
                        ? `Time trap: ${lying[0].station.name}`
                        : `${lying.length} time traps`
                }
                onTap={() => setOpen(true)}
            />
            <button
                type="button"
                className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                onClick={() => setOpen(true)}
            >
                <Timer aria-hidden className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate font-semibold">
                    {lying.length === 1
                        ? `Time trap: ${lying[0].station.name}`
                        : `${lying.length} time traps`}
                </span>
                {lying.length === 1 && (
                    <span className="shrink-0 tabular-nums">
                        {trapWorth(lying[0], now).minutes} min
                    </span>
                )}
                <ChevronRight aria-hidden className="size-4 shrink-0" />
            </button>
            {open && (
                <Sheet label="Time traps" onDismiss={() => setOpen(false)}>
                    <TimeTraps />
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => setOpen(false)}
                    >
                        Close
                    </button>
                </Sheet>
            )}
        </>
    );
};

export const LayTrap = ({ onClose }: { onClose: () => void }) => {
    const { stations, error, reload } = useStationList();
    const [query, setQuery] = useState("");
    const [chosen, setChosen] = useState<Trap["station"] | null>(null);
    const wanted = query.trim().toLowerCase();
    const found = (stations ?? [])
        .map(stationOf)
        .filter((s) => s.name.toLowerCase().includes(wanted))
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, 40);

    return (
        <Sheet label="Time trap" onDismiss={onClose}>
            <div className="flex items-center gap-1">
                <h2 className="min-w-0 flex-1 break-words text-[17px] font-semibold">
                    {chosen ? `Trap at ${chosen.name}` : "Time trap"}
                </h2>
                <button
                    type="button"
                    aria-label="Close"
                    className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={onClose}
                >
                    <X aria-hidden className="size-5" />
                </button>
            </div>
            {chosen ? (
                <>
                    <Note>The seekers are told this station.</Note>
                    <div className="flex gap-2 [&>button]:flex-1">
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => setChosen(null)}
                        >
                            Back
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() => {
                                layTrap(chosen);
                                onClose();
                            }}
                        >
                            Lay the trap
                        </button>
                    </div>
                </>
            ) : (
                <>
                    <input
                        type="search"
                        className={inputClass}
                        aria-label="Name of the station"
                        placeholder="Station"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                    {error ? (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={reload}
                        >
                            Stations did not load. Try again
                        </button>
                    ) : (
                        !stations && <Note>Loading stations…</Note>
                    )}
                    <ul className="flex h-[45dvh] flex-col divide-y divide-border overflow-y-auto">
                        {found.map((station) => (
                            <li key={station.id} className="flex">
                                <button
                                    type="button"
                                    className="min-h-11 min-w-0 flex-1 truncate text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                                    onClick={() => setChosen(station)}
                                >
                                    {station.name}
                                </button>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </Sheet>
    );
};

/** Marks the lying traps on the map; returns how to stop. */
export const startTrapMarks = () =>
    traps.subscribe((list) => {
        const points = list
            .filter((t) => t.sprungAt === undefined)
            .map(
                (t): Overlay => ({
                    type: "point",
                    id: `trap-${t.id}`,
                    lat: t.station.lat,
                    lng: t.station.lng,
                    kind: "trap",
                    label: `Time trap, ${t.station.name}`,
                }),
            );
        mapOverlays.setKey("traps", points.length ? points : undefined);
    });

/** Traps the hider was asked about and has not answered, kept past the visit. */
const asked = atom<{ open: string[]; quiet: string[] }>({
    open: [],
    quiet: [],
});

/** Keeps the map marks and asks the hider about visits. */
export const TrapWatch = () => {
    const list = useStore(traps);
    const hiding = useStore(hider).enabled;
    const who = useStore(players);
    const clock = useStore(gameClock);
    const now = useNow();
    const { open } = useStore(asked);
    useEffect(() => startTrapMarks(), []);

    const near =
        hiding && clock?.foundAt == null
            ? trapsNear(list, who, now).map((t) => t.id)
            : [];
    useEffect(() => {
        const { open, quiet } = asked.get();
        const fresh = near.filter(
            (id) => !open.includes(id) && !quiet.includes(id),
        );
        // A "no" holds until they have left and come back
        const still = quiet.filter((id) => near.includes(id));
        if (!fresh.length && still.length === quiet.length) return;
        if (fresh.length) navigator.vibrate?.([200, 100, 200]);
        asked.set({ open: [...open, ...fresh], quiet: still });
    }, [near.join()]);

    const trap = hiding
        ? list.find((t) => open.includes(t.id) && t.sprungAt === undefined)
        : undefined;
    if (!trap) return null;
    const answer = (yes: boolean) => {
        if (yes) springTrap(trap.id);
        const { open, quiet } = asked.get();
        asked.set({
            open: open.filter((id) => id !== trap.id),
            // Gone already: ask again on the next visit
            quiet: near.includes(trap.id) ? [...quiet, trap.id] : quiet,
        });
    };
    return (
        <Sheet label="Time trap" onDismiss={() => answer(false)}>
            <h2 className="break-words text-[17px] font-semibold">
                Did they pass through {trap.station.name}?
            </h2>
            <div className="flex gap-2 [&>button]:flex-1">
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => answer(false)}
                >
                    No
                </button>
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => answer(true)}
                >
                    Yes, +{trapWorth(trap, now).minutes} min
                </button>
            </div>
        </Sheet>
    );
};
