/** The one zone the seekers search: a sign in the tab, and all about it. */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import {
    Check,
    ChevronRight,
    Eraser,
    Footprints,
    LocateFixed,
    Map as MapIcon,
    ScanSearch,
    TriangleAlert,
} from "lucide-react";
import { useMemo, useState } from "react";

import { FoundButton } from "@/components/game/FoundButton";
import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { useSure } from "@/components/hider/useSure";
import {
    Pair,
    Row,
    Rows,
    Sign,
    SIGN_BUTTON,
    SwitchRow,
} from "@/components/tabs/parts";
import { Segmented } from "@/components/ui/segmented";
import {
    allowWalk,
    clearWalk,
    endgameWalk,
    showWalk,
    walkState,
} from "@/lib/endgameWalk";
import { gameClock, gameNow, second } from "@/lib/game/ledger";
import { isPaused, phaseOf } from "@/lib/game/model";
import type { HiderBasis } from "@/lib/hider";
import { openPage } from "@/lib/panelPages";
import {
    againstText,
    areaText,
    checkStation,
    endSearch,
    percentText,
    searchState,
    setSearchBasis,
    setSearchStop,
    stationSearch,
} from "@/lib/searchStation";

import { Notices } from "./Status";

/** Where the sign is, to scroll to it. */
export const SEARCH_SIGN = "search-sign";

const BASES: { value: HiderBasis; label: string }[] = [
    { value: "station", label: "Station" },
    { value: "spot", label: "Spot" },
];

/** What is left of the zone, once worked out. */
const useLeft = () => {
    const shown = useStore(searchState);
    const found = shown?.state === "ready" ? shown : null;
    return useMemo(
        () =>
            found && {
                share: percentText(
                    turf.area(found.remaining) / turf.area(found.zone),
                ),
                area: areaText(turf.area(found.remaining)),
            },
        [found],
    );
};

const CanFind = () => {
    // Ticks every second; the clock itself is read fresh
    useStore(second);
    const clock = useStore(gameClock);
    const now = gameNow();
    return phaseOf(clock, now) === "seeking" && !isPaused(clock!, now) ? (
        <FoundButton label="Found them" className={SIGN_BUTTON} />
    ) : null;
};

export const SearchSign = () => {
    const search = useStore(stationSearch);
    const shown = useStore(searchState);
    const left = useLeft();
    if (!search || search.hider) return null;
    const found = shown?.state === "ready" ? shown : null;
    const problem = !!found?.problems.length || shown?.state === "error";
    return (
        <div id={SEARCH_SIGN}>
            <Sign
                icon={problem ? TriangleAlert : ScanSearch}
                title={found?.name ?? "Searching…"}
                sub={
                    <span className="inline-flex flex-wrap items-center">
                        {problem
                            ? "Does not fit"
                            : left && `${left.share} left`}
                        {(problem || left) && ", "}details
                        <ChevronRight className="size-3.5" aria-hidden />
                    </span>
                }
                onOpen={() => openPage("stations", "search")}
                action={<CanFind />}
            />
        </div>
    );
};

/** Where this phone has been in the zone; nobody else sees it. */
const Walk = () => {
    const shown = useStore(showWalk);
    const state = useStore(walkState);
    const { steps } = useStore(endgameWalk);
    const clear = useSure(true, clearWalk);
    return (
        <>
            <Rows>
                <SwitchRow
                    icon={Footprints}
                    title="Show where I walked"
                    hint="Only on this phone, while the app is open"
                    checked={shown}
                    onChange={(on) => showWalk.set(on)}
                />
                {shown && state === "ask" && (
                    <Row
                        icon={LocateFixed}
                        title="Turn on GPS for it"
                        onClick={allowWalk}
                    />
                )}
                {steps.length > 0 && (
                    <Row
                        icon={Eraser}
                        title={
                            clear.sure
                                ? "Tap again to clear it"
                                : "Clear where I walked"
                        }
                        arrow={null}
                        onClick={clear.tap}
                    />
                )}
            </Rows>
            {shown && state === "blocked" && (
                <Notices
                    list={[
                        "Location is blocked. Allow it in your browser settings.",
                    ]}
                />
            )}
        </>
    );
};

export const SearchPage = () => {
    const search = useStore(stationSearch);
    const shown = useStore(searchState);
    const left = useLeft();
    /** The station whose check is open. */
    const [checked, setChecked] = useState<string | null>(null);
    if (!search || search.hider) return null;

    const found = shown?.state === "ready" ? shown : null;
    const check =
        found && checked === search.stationId ? checkStation(found) : null;

    return (
        <>
            <div className="px-4">
                <h3 className="break-words text-[17px] font-semibold leading-tight">
                    Searching {found?.name ?? "…"}
                </h3>
                {left && (
                    <p className="text-[13px] tabular-nums text-muted-foreground">
                        {left.share} of the zone left ({left.area})
                    </p>
                )}
            </div>
            <Pair className="mx-2">
                <button
                    type="button"
                    className={primaryClass}
                    disabled={!found}
                    aria-expanded={!!check}
                    onClick={() => setChecked(check ? null : search.stationId)}
                >
                    <Check aria-hidden className="size-4 shrink-0" />
                    Does it fit?
                </button>
                <button
                    type="button"
                    className={actionClass}
                    onClick={endSearch}
                >
                    <MapIcon aria-hidden className="size-4 shrink-0" />
                    Whole map
                </button>
            </Pair>
            {check && (
                <div role="status" className="flex items-center gap-3 px-4">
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
                    <p className="min-w-0 break-words text-[17px] font-semibold">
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
            {shown?.state === "loading" && (
                <p role="status" className="px-4 text-[13px]">
                    Working out the zone…
                </p>
            )}
            {shown?.state === "error" && (
                <Notices list={[`Could not work this out. ${shown.message}`]} />
            )}
            {found && <Notices list={[...found.problems, ...found.notices]} />}
            {(found?.locations.length ?? 0) > 1 ? (
                <div className="mx-2">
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
                </div>
            ) : (
                found && (
                    <p className="px-4 text-[13px] text-muted-foreground first-letter:uppercase">
                        {found.stop
                            ? found.stop.detail || "one stop"
                            : "all locations"}
                    </p>
                )
            )}
            {found?.rows.length === 0 && (
                <p className="px-4 text-[13px]">
                    No answered questions. Search the whole zone.
                </p>
            )}
            {!!found?.rows.length && (
                <>
                    <p className="px-4 text-[13px] text-muted-foreground">
                        What if they answered from somewhere else? Only the map
                        on this phone changes.
                    </p>
                    <Rows label="Answers counted from">
                        {found.rows.map((row) => (
                            <Row
                                key={row.key}
                                title={
                                    <span className="text-[13px]">
                                        {!!row.number && (
                                            <span className="font-semibold tabular-nums">
                                                {row.number}.{" "}
                                            </span>
                                        )}
                                        {row.text}
                                    </span>
                                }
                                hint={
                                    row.problem ? (
                                        <span className="font-semibold text-foreground">
                                            Does not fit
                                        </span>
                                    ) : undefined
                                }
                                value={row.fixed ? "Station" : undefined}
                                end={
                                    row.fixed ? undefined : (
                                        <Segmented
                                            label={`${row.number ? `Question ${row.number}` : row.text} counted from`}
                                            options={BASES}
                                            value={
                                                search.basis[row.key] ??
                                                row.basis
                                            }
                                            onChange={(value) =>
                                                setSearchBasis(row.key, value)
                                            }
                                            className="-mr-2"
                                        />
                                    )
                                }
                            />
                        ))}
                    </Rows>
                </>
            )}
            <Walk />
        </>
    );
};
