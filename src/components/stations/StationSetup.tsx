/** Choosing the stations of the game, before it starts. */
import { useStore } from "@nanostores/react";
import _ from "lodash";
import { useMemo, useState } from "react";

import { shownStation } from "@/components/hider/stationsController";
import { actionClass, inputClass } from "@/components/hider/styles";
import { useAllStations } from "@/components/hider/useStationList";
import { panelSize } from "@/lib/appearance";
import {
    customStations,
    disabledStations,
    includeDefaultStations,
    useCustomStations,
} from "@/lib/context";
import { isLocked } from "@/lib/game/ledger";
import { requestStations } from "@/lib/game/requests";
import { mapPick } from "@/lib/mapOverlays";
import { cn } from "@/lib/utils";
import type { StationPlace } from "@/maps/api";
import { allStops, extractStationLabel } from "@/maps/geo-utils";

const PAGE = 50;
/** Ids of stations added here; no "/", which marks OpenStreetMap ids. */
const ADDED = "added-";

const addedIds = (station: StationPlace) =>
    allStops([station])
        .map((x) => String(x.properties.id))
        .filter((id) => id.startsWith(ADDED));

export const addStation = (name: string, lat: number, lng: number) => {
    // The map's stations stay
    if (!useCustomStations.get()) {
        includeDefaultStations.set(true);
        useCustomStations.set(true);
    }
    customStations.set([
        ...customStations.get(),
        { id: `${ADDED}${Date.now()}`, name, lat, lng },
    ]);
};

function AddStation() {
    const [name, setName] = useState("");
    const locked = useStore(isLocked);

    return (
        <form
            className="flex gap-2"
            onSubmit={(e) => {
                e.preventDefault();
                const wanted = name.trim();
                if (!wanted) return;
                // Half height leaves the map usable on phones
                panelSize.set("half");
                mapPick.setKey("pick", {
                    hint: `Tap where ${wanted} is`,
                    onPick: (lat, lng) => {
                        mapPick.setKey("pick", undefined);
                        addStation(wanted, lat, lng);
                        setName("");
                    },
                });
            }}
        >
            <input
                className={inputClass}
                placeholder="Add a missing station"
                aria-label="Name of the missing station"
                value={name}
                onChange={(e) => setName(e.target.value)}
            />
            <button
                type="submit"
                className={cn(actionClass, "shrink-0")}
                disabled={!name.trim() || locked}
            >
                Place on map
            </button>
        </form>
    );
}

export function StationSetup() {
    const { stations, error, reload } = useAllStations();
    const disabled = useStore(disabledStations);
    const [search, setSearch] = useState("");
    const [shown, setShown] = useState(PAGE);
    const locked = useStore(isLocked);
    const marked = useStore(shownStation);
    const [asked, setAsked] = useState(false);
    const change = (
        wanted: { on?: string[]; off?: string[] },
        label: string,
    ) => setAsked(requestStations(wanted, label) === "asked");

    const sorted = useMemo(
        () =>
            _.sortBy(stations ?? [], [
                // Stops without a name show their coordinates
                (x) => String(extractStationLabel(x)).includes("°"),
                (x) => String(extractStationLabel(x)).toLowerCase(),
            ]),
        [stations],
    );
    const wanted = search.trim().toLowerCase();
    const matches = wanted
        ? sorted.filter((x) =>
              String(extractStationLabel(x)).toLowerCase().includes(wanted),
          )
        : sorted;
    const off = new Set(disabled);
    const inGame = sorted.filter((x) => !off.has(x.properties.id)).length;

    const remove = (station: StationPlace) => {
        const ids = new Set(addedIds(station));
        customStations.set(
            customStations.get().filter((x) => !ids.has(String(x.id))),
        );
        disabledStations.set(
            disabled.filter((x) => x !== station.properties.id),
        );
    };

    return (
        <section className="flex flex-col gap-2">
            <h3 className="text-[17px] font-semibold">Stations of the game</h3>
            <AddStation />
            {locked && (
                <p role="status" className="text-[13px]">
                    {asked
                        ? "Asked. The other side has to agree."
                        : "A game is running: the other side has to agree to a change."}
                </p>
            )}
            {error ? (
                <div className="flex items-center justify-between gap-2">
                    <p className="text-[13px] text-destructive">
                        Could not load the stations. {error}
                    </p>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={reload}
                    >
                        Retry
                    </button>
                </div>
            ) : !stations ? (
                <p role="status" className="text-[13px]">
                    Loading stations…
                </p>
            ) : (
                <>
                    <div className="flex items-center gap-2">
                        <p className="min-w-0 flex-1 text-[13px] tabular-nums">
                            {inGame} of {sorted.length} in the game
                        </p>
                        <button
                            type="button"
                            className={cn(actionClass, "px-2 text-[13px]")}
                            disabled={inGame === sorted.length}
                            onClick={() =>
                                change({ on: disabled }, "Use all stations")
                            }
                        >
                            Enable all
                        </button>
                        <button
                            type="button"
                            className={cn(actionClass, "px-2 text-[13px]")}
                            disabled={inGame === 0}
                            onClick={() =>
                                change(
                                    {
                                        off: sorted.map((x) => x.properties.id),
                                    },
                                    "Leave out all stations",
                                )
                            }
                        >
                            Disable all
                        </button>
                    </div>
                    <input
                        type="search"
                        className={inputClass}
                        placeholder="Search all stations"
                        aria-label="Search all stations"
                        value={search}
                        onChange={(e) => {
                            setSearch(e.target.value);
                            setShown(PAGE);
                        }}
                    />
                    <ul className="flex flex-col">
                        {matches.slice(0, shown).map((station) => {
                            const id = station.properties.id;
                            const on = !off.has(id);
                            const name = String(extractStationLabel(station));
                            return (
                                <li
                                    key={id}
                                    className="flex items-center gap-1"
                                >
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={on}
                                        aria-label={`${name} in the game`}
                                        className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        onClick={() =>
                                            change(
                                                on
                                                    ? { off: [id] }
                                                    : { on: [id] },
                                                `${on ? "Leave out" : "Use"} ${name}`,
                                            )
                                        }
                                    >
                                        <span
                                            aria-hidden
                                            className={cn(
                                                "flex h-5 w-9 shrink-0 rounded-full border p-0.5",
                                                on
                                                    ? "justify-end border-primary bg-primary"
                                                    : "justify-start border-muted-foreground",
                                            )}
                                        >
                                            <span
                                                className={cn(
                                                    "size-3.5 rounded-full",
                                                    on
                                                        ? "bg-primary-foreground"
                                                        : "bg-muted-foreground",
                                                )}
                                            />
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        aria-label={`Show ${name} on the map`}
                                        aria-pressed={marked?.id === id}
                                        className={cn(
                                            "min-h-11 min-w-0 flex-1 break-words rounded-md px-1 text-left text-[15px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                            !on &&
                                                "text-muted-foreground line-through",
                                            marked?.id === id &&
                                                "font-semibold underline underline-offset-4",
                                        )}
                                        onClick={() => {
                                            const [lng, lat] =
                                                station.geometry.coordinates;
                                            panelSize.set("half");
                                            shownStation.set(
                                                marked?.id === id
                                                    ? null
                                                    : { id, name, lat, lng },
                                            );
                                        }}
                                    >
                                        {name}
                                    </button>
                                    {addedIds(station).length > 0 && !locked && (
                                        <button
                                            type="button"
                                            aria-label={`Remove ${name}`}
                                            className={cn(
                                                actionClass,
                                                "shrink-0 px-2 text-[13px]",
                                            )}
                                            onClick={() => remove(station)}
                                        >
                                            Remove
                                        </button>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                    {matches.length === 0 && (
                        <p className="text-[13px]">
                            No station with that name.
                        </p>
                    )}
                    {matches.length > shown && (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => setShown(shown + PAGE)}
                        >
                            Show more ({matches.length - shown} left)
                        </button>
                    )}
                </>
            )}
        </section>
    );
}
