/**
 * The endgame map of one station in words: the same for seekers and hiders, so
 * that both can read and compare it.
 */
import { useStore } from "@nanostores/react";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";

import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { hidingRadius, hidingRadiusUnits, questions } from "@/lib/context";
import { hider, type HiderBasis } from "@/lib/hider";
import { questionNumber } from "@/lib/questionStyle";
import {
    type Difference,
    hiderSpecOf,
    mineState,
    resetSearchBasis,
    searchState,
    setSearchBasis,
    setSearchStop,
    showTheirs,
    specOf,
    stationSearch,
    stopSearch,
    zoneDifferences,
    type ZoneSpec,
} from "@/lib/searchStation";
import { room, sharedZones, shareZone } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

const BASES: [HiderBasis, string][] = [
    ["station", "Station"],
    ["spot", "Spot"],
];

const pressedClass =
    "border-primary bg-primary text-primary-foreground hover:bg-primary";
const smallClass = cn(actionClass, "min-h-10 px-2 py-1 text-[13px]");

const Warning = ({ children }: { children: React.ReactNode }) => (
    <p className="flex gap-2 break-words text-[13px]">
        <TriangleAlert
            className="size-4 shrink-0 text-destructive"
            aria-hidden
        />
        {children}
    </p>
);

function Choice<T>({
    label,
    options,
    value,
    disabled,
    onChange,
}: {
    label: string;
    options: [T, string][];
    value: T;
    disabled?: boolean;
    onChange: (value: T) => void;
}) {
    return (
        <div className="flex shrink-0 gap-1" role="group" aria-label={label}>
            {options.map(([option, name]) => (
                <button
                    key={name}
                    type="button"
                    disabled={disabled}
                    aria-pressed={value === option}
                    className={cn(
                        smallClass,
                        "grow",
                        value === option && pressedClass,
                    )}
                    onClick={() => onChange(option)}
                >
                    {name}
                </button>
            ))}
        </div>
    );
}

const place = (stop: ZoneSpec["stop"]) =>
    stop ? stop.detail || "one stop" : "all locations";

const from = (basis: HiderBasis) =>
    basis === "spot" ? "from the spot" : "from the station";

function DifferenceRow({ difference }: { difference: Difference }) {
    const list = useStore(questions);
    if (difference.type === "station") {
        return (
            <li>
                Other station: you have {difference.mine}, they have{" "}
                {difference.theirs}.
            </li>
        );
    }
    if (difference.type === "stop") {
        return (
            <li>
                Other location: you have {place(difference.mine)}, they have{" "}
                {place(difference.theirs)}.
            </li>
        );
    }
    const name = `Question ${questionNumber(list, difference.key)}`;
    if (difference.type !== "basis") {
        return (
            <li>
                {name}: only on{" "}
                {difference.type === "only-mine" ? "your" : "their"} map.
            </li>
        );
    }
    return (
        <li className="flex items-center justify-between gap-2">
            <span>
                {name}: you count it {from(difference.mine)}, they count it{" "}
                {from(difference.theirs)}.
            </span>
            <button
                type="button"
                className={cn(smallClass, "shrink-0")}
                onClick={() =>
                    setSearchBasis(difference.key, difference.theirs)
                }
            >
                Count it like them
            </button>
        </li>
    );
}

/** Sharing my map with the room, and how theirs differs from mine. */
function Compare() {
    const search = useStore(stationSearch)!;
    const mine = useStore(mineState);
    const shared = useStore(sharedZones);
    const list = useStore(questions);
    const state = useStore(hider);
    const radius = useStore(hidingRadius);
    const unit = useStore(hidingRadiusUnits);
    const inRoom = !!useStore(room);
    const [confirming, setConfirming] = useState(false);
    if (!inRoom) return null;

    const others = search.hider ? "seekers" : "hiders";
    const sent = shared[search.hider ? "hider" : "seeker"];
    const theirs = shared[search.hider ? "seeker" : "hider"];
    const found = mine?.state === "ready" ? mine : null;
    const current =
        found &&
        (search.hider
            ? hiderSpecOf(found, list, state, radius, unit)
            : specOf(found));
    const outdated =
        !!sent && !!current && zoneDifferences(current, sent).length > 0;
    const differences =
        theirs && found ? zoneDifferences(specOf(found), theirs) : null;

    return (
        <div className="flex flex-col gap-2 border-t border-border pt-2">
            {theirs && (
                <>
                    <div role="status" className="text-[13px]">
                        <p className="font-semibold">
                            {differences === null
                                ? "Comparing…"
                                : differences.length === 0
                                  ? "Same map"
                                  : "The maps differ"}
                        </p>
                        {!!differences?.length && (
                            <ul className="flex flex-col gap-1">
                                {differences.map((x) => (
                                    <DifferenceRow
                                        key={`${x.type} ${"key" in x ? x.key : ""}`}
                                        difference={x}
                                    />
                                ))}
                            </ul>
                        )}
                    </div>
                    <Choice
                        label="Which map is shown"
                        options={[
                            [false, "My map"],
                            [true, "Their map"],
                        ]}
                        value={search.theirs}
                        onChange={showTheirs}
                    />
                </>
            )}
            {sent ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                    <p role="status">
                        Shared with the {others}
                        {sent.by && ` by ${sent.by}`}: {sent.station.name}
                        {outdated && ". This map is different now."}
                    </p>
                    {outdated && (
                        <button
                            type="button"
                            className={smallClass}
                            onClick={() => shareZone(current)}
                        >
                            Share this one
                        </button>
                    )}
                    <button
                        type="button"
                        className={smallClass}
                        onClick={() => shareZone(null)}
                    >
                        Stop sharing
                    </button>
                </div>
            ) : (
                <button
                    type="button"
                    className={actionClass}
                    disabled={!current}
                    onClick={() => setConfirming(true)}
                >
                    Compare with the {others}
                </button>
            )}
            <AlertDialog open={confirming} onOpenChange={setConfirming}>
                <AlertDialogContent className="pointer-events-auto">
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            Show your map to the {others}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {search.hider
                                ? "The seekers see your station and which answers came from your spot. Your exact spot stays on this phone. Only do this if the seekers already know the endgame has begun."
                                : "The hiders see which station you are searching (and which location, if you picked one) and how you count each question: from the station or from the spot."}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="h-11">
                            Don&apos;t share
                        </AlertDialogCancel>
                        <AlertDialogAction
                            className="h-11"
                            onClick={() => current && shareZone(current)}
                        >
                            Share
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

export function SearchView() {
    const search = useStore(stationSearch);
    const mine = useStore(mineState);
    const shown = useStore(searchState);
    if (!search) return null;

    const own = mine?.state === "ready" ? mine : null;
    const found = shown?.state === "ready" ? shown : null;
    const title = search.theirs
        ? "Their map"
        : search.hider
          ? "Your zone"
          : "Searching";

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
                <h3 className="min-w-0 break-words text-[17px] font-semibold leading-tight">
                    {title}
                    {found && `: ${found.name}`}
                </h3>
                <button
                    type="button"
                    className={cn(primaryClass, "shrink-0")}
                    onClick={stopSearch}
                >
                    Stop
                </button>
            </div>
            {!search.hider &&
            !search.theirs &&
            (own?.locations.length ?? 0) > 1 ? (
                <select
                    className={inputClass}
                    aria-label="Location"
                    value={search.stopId ?? ""}
                    onChange={(e) => setSearchStop(e.target.value || null)}
                >
                    <option value="">All locations</option>
                    {own!.locations.map((x) => (
                        <option key={x.id} value={x.id}>
                            {x.detail}
                        </option>
                    ))}
                </select>
            ) : (
                found && (
                    <p className="text-[13px] text-muted-foreground">
                        {place(found.stop).replace(/^./, (c) =>
                            c.toUpperCase(),
                        )}
                    </p>
                )
            )}
            {shown?.state === "loading" && (
                <p role="status" className="text-[13px]">
                    Working out the zone…
                </p>
            )}
            {shown?.state === "error" && (
                <Warning>Could not work this out. {shown.message}</Warning>
            )}
            {found && (
                <>
                    {[...found.problems, ...found.notices].map((text) => (
                        <Warning key={text}>{text}</Warning>
                    ))}
                    {found.rows.length === 0 && (
                        <p className="text-[13px]">
                            No answered questions. Search the whole zone.
                        </p>
                    )}
                    <ul className="flex flex-col divide-y divide-border">
                        {found.rows.map((row) => {
                            const basis = search.theirs
                                ? row.basis
                                : (search.basis[row.key] ?? row.basis);
                            return (
                                <li
                                    key={row.key}
                                    className="flex items-center justify-between gap-2 py-1"
                                >
                                    <span className="min-w-0 break-words text-[13px] leading-tight">
                                        <b className="tabular-nums">
                                            {row.number}.
                                        </b>{" "}
                                        {row.text}
                                        {row.problem && " (does not fit)"}
                                    </span>
                                    {row.fixed ? (
                                        <span className="shrink-0 px-2 text-[13px] text-muted-foreground">
                                            Station
                                        </span>
                                    ) : (
                                        <Choice
                                            label={`Question ${row.number} counted from`}
                                            options={BASES}
                                            value={basis}
                                            disabled={search.theirs}
                                            onChange={(value) =>
                                                setSearchBasis(row.key, value)
                                            }
                                        />
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                </>
            )}
            {search.hider &&
                !search.theirs &&
                Object.keys(search.basis).length > 0 && (
                    <button
                        type="button"
                        className={smallClass}
                        onClick={resetSearchBasis}
                    >
                        Reset to what your answers used
                    </button>
                )}
            <Compare />
        </div>
    );
}
