/**
 * The endgame map of one station in words, for seekers and for a hider looking
 * at their own zone.
 */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { BookOpen, Check, TriangleAlert } from "lucide-react";
import { useState } from "react";

import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { useSure } from "@/components/hider/useSure";
import { openRulebook } from "@/components/rulebook/Rulebook";
import {
    allowWalk,
    clearWalk,
    endgameWalk,
    showWalk,
    walkState,
} from "@/lib/endgameWalk";
import type { HiderBasis } from "@/lib/hider";
import {
    againstText,
    areaText,
    checkStation,
    endSearch,
    resetSearchBasis,
    searchState,
    setSearchBasis,
    setSearchStop,
    shareText,
    stationSearch,
    stopSearch,
    type ZoneStop,
} from "@/lib/searchStation";
import { room } from "@/lib/share/roomSession";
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
    onChange,
}: {
    label: string;
    options: [T, string][];
    value: T;
    onChange: (value: T) => void;
}) {
    return (
        <div className="flex shrink-0 gap-1" role="group" aria-label={label}>
            {options.map(([option, name]) => (
                <button
                    key={name}
                    type="button"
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

/** Where this phone has been in the zone; nobody else sees it. */
function Walk() {
    const shown = useStore(showWalk);
    const state = useStore(walkState);
    const { steps } = useStore(endgameWalk);
    const clear = useSure(true, clearWalk);
    return (
        <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
                <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 text-[15px]">
                    <input
                        type="checkbox"
                        className="size-5 shrink-0 accent-primary"
                        checked={shown}
                        onChange={(e) => showWalk.set(e.target.checked)}
                    />
                    <span className="leading-tight">
                        Show where I walked
                        <span className="block text-[13px] text-muted-foreground">
                            Only on this phone, while the app is open.
                        </span>
                    </span>
                </label>
                {steps.length > 0 && (
                    <button
                        type="button"
                        className={smallClass}
                        onClick={clear.tap}
                    >
                        {clear.sure ? "Yes, clear" : "Clear"}
                    </button>
                )}
            </div>
            {shown && state === "ask" && (
                <button
                    type="button"
                    className={smallClass}
                    onClick={allowWalk}
                >
                    Turn on GPS for it
                </button>
            )}
            {shown && state === "blocked" && (
                <Warning>
                    Location is blocked. Allow it in your browser settings.
                </Warning>
            )}
        </div>
    );
}

const place = (stop: ZoneStop | null) =>
    stop ? stop.detail || "one stop" : "all locations";

export function SearchView() {
    const search = useStore(stationSearch);
    const shown = useStore(searchState);
    /** The station whose check is open. */
    const [checked, setChecked] = useState<string | null>(null);
    const stop = useSure(!!useStore(room), endSearch);
    if (!search) return null;

    const found = shown?.state === "ready" ? shown : null;
    const check =
        found && !search.hider && checked === search.stationId
            ? checkStation(found)
            : null;

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
                <h3 className="min-w-0 break-words text-[17px] font-semibold leading-tight">
                    {search.hider ? "Your zone: " : "Endgame at "}
                    {found?.name ?? "…"}
                </h3>
                <span className="flex shrink-0 items-center gap-1">
                    {search.hider && (
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={stopSearch}
                        >
                            Close
                        </button>
                    )}
                    <button
                        type="button"
                        aria-label="Rules"
                        className="flex size-11 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => openRulebook("endgame")}
                    >
                        <BookOpen aria-hidden className="size-5" />
                    </button>
                </span>
            </div>
            {!search.hider && (
                <div className="grid grid-cols-2 gap-2">
                    <button
                        type="button"
                        className={primaryClass}
                        disabled={!found}
                        aria-expanded={!!check}
                        onClick={() =>
                            setChecked(check ? null : search.stationId)
                        }
                    >
                        Check
                    </button>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={stop.tap}
                    >
                        {stop.sure ? "Yes, for all" : "Stop endgame"}
                    </button>
                </div>
            )}
            {check && (
                <div role="status" className="flex items-center gap-3">
                    {check.fits ? (
                        <Check
                            aria-hidden
                            strokeWidth={3}
                            className="size-14 shrink-0 text-green-700 dark:text-green-400"
                        />
                    ) : (
                        <TriangleAlert
                            aria-hidden
                            strokeWidth={2.5}
                            className="size-14 shrink-0 text-destructive"
                        />
                    )}
                    <p className="min-w-0 text-[17px] font-semibold">
                        {!check.fits
                            ? againstText(check.against)
                            : found!.rows.length === 0
                              ? "No answers to check yet"
                              : found!.notices.length
                                ? "Nothing speaks against it, see below"
                                : "The answers fit"}
                    </p>
                </div>
            )}
            {found && !search.hider && (
                <p className="text-[15px] tabular-nums">
                    {shareText(
                        turf.area(found.remaining) / turf.area(found.zone),
                    )}{" "}
                    of the zone left ({areaText(turf.area(found.remaining))})
                </p>
            )}
            {!search.hider && (found?.locations.length ?? 0) > 1 ? (
                <select
                    className={inputClass}
                    aria-label="Location"
                    value={search.stopId ?? ""}
                    onChange={(e) => setSearchStop(e.target.value || null)}
                >
                    <option value="">All locations</option>
                    {found!.locations.map((x) => (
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
            {!search.hider && <Walk />}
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
                            const basis = search.basis[row.key] ?? row.basis;
                            return (
                                <li
                                    key={row.key}
                                    className="flex items-center justify-between gap-2 py-1"
                                >
                                    <span className="min-w-0 break-words text-[13px] leading-tight">
                                        <b className="tabular-nums">
                                            {row.number
                                                ? `${row.number}. `
                                                : ""}
                                        </b>
                                        {row.text}
                                        {row.problem && " (does not fit)"}
                                    </span>
                                    {row.fixed ? (
                                        <span className="shrink-0 px-2 text-[13px] text-muted-foreground">
                                            Station
                                        </span>
                                    ) : (
                                        <Choice
                                            label={`${row.number ? `Question ${row.number}` : row.text} counted from`}
                                            options={BASES}
                                            value={basis}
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
            {search.hider && Object.keys(search.basis).length > 0 && (
                <button
                    type="button"
                    className={smallClass}
                    onClick={resetSearchBasis}
                >
                    Reset to what your answers used
                </button>
            )}
        </div>
    );
}
