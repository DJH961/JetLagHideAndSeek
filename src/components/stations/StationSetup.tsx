/** Choosing the stations of the game, before it starts. */
import { useStore } from "@nanostores/react";
import _ from "lodash";
import { MapPin } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";

import { shownStation } from "@/components/hider/stationsController";
import { actionClass, inputClass } from "@/components/hider/styles";
import { useLines } from "@/components/hider/useLines";
import { useAllStations } from "@/components/hider/useStationList";
import { SwitchMark } from "@/components/settingsParts";
import { SearchField } from "@/components/stations/SearchField";
import {
    ServiceFilter,
    useService,
    WaitingNote,
} from "@/components/stations/ServiceFilter";
import { LineBadges, useStopLines } from "@/components/stations/StopLines";
import { panelSize } from "@/lib/appearance";
import {
    customStations,
    disabledStations,
    includeDefaultStations,
    useCustomStations,
} from "@/lib/context";
import { askStationsAndFilter } from "@/lib/game/askedFilter";
import { mySide } from "@/lib/game/clock";
import { isLocked, requests } from "@/lib/game/ledger";
import type { Request } from "@/lib/game/model";
import { proposeStations } from "@/lib/game/proposals";
import { hider } from "@/lib/hider";
import { mapPick } from "@/lib/mapOverlays";
import { cn } from "@/lib/utils";
import type { StationPlace } from "@/maps/api";
import { allStops, extractStationLabel } from "@/maps/geo-utils";
import { serviceNotes } from "@/maps/service";
import { matchesSearch } from "@/maps/stopLines";

const PAGE = 50;
/** Ids of stations added here; no "/", which marks OpenStreetMap ids. */
const ADDED = "added-";

const addedIds = (station: StationPlace) =>
    allStops([station])
        .map((x) => String(x.properties.id))
        .filter((id) => id.startsWith(ADDED));

export const addStation = (name: string, lat: number, lng: number) => {
    if (isLocked.get()) {
        proposeStations({
            add: [{ id: `${ADDED}${Date.now()}`, name, lat, lng }],
        });
        return;
    }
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
    const hiding = useStore(hider).enabled;

    return (
        <form
            className="mx-2 flex flex-wrap gap-1"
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
                className={cn(inputClass, "w-auto flex-[1_1_9rem]")}
                placeholder="Add a missing station"
                aria-label="Name of the missing station"
                value={name}
                onChange={(e) => setName(e.target.value)}
            />
            <button
                type="submit"
                className={cn(actionClass, "shrink-0")}
                disabled={!name.trim()}
            >
                Place on map
            </button>
            {locked && hiding && (
                <p className="w-full px-2 text-[13px]">
                    The seekers see where you place it.
                </p>
            )}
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
    const side = mySide(useStore(hider).enabled);
    /** What my side asked for and the other has not answered yet. */
    const waiting = useStore(requests).filter(
        (r) => r.type === "stations" && r.state === "open" && r.by === side,
    ) as Extract<Request, { type: "stations" }>[];
    const waits = new Set(waiting.flatMap((r) => [...r.on, ...r.off]));
    const ask = askStationsAndFilter;
    const change = (
        wanted: { on?: string[]; off?: string[] },
        label: string,
    ) => {
        ask(wanted, label, { kind: "hand" });
    };
    const service = useService(stations);
    const notes = useStore(serviceNotes);
    const { lines } = useLines();
    const badgesOf = useStopLines(stations, lines);

    const sorted = useMemo(
        () =>
            _.sortBy(stations ?? [], [
                // Stops without a name show their coordinates
                (x) => String(extractStationLabel(x)).includes("°"),
                (x) => String(extractStationLabel(x)).toLowerCase(),
            ]),
        [stations],
    );
    const matches = search.trim()
        ? sorted.filter((x) =>
              matchesSearch(
                  String(extractStationLabel(x)),
                  badgesOf(x),
                  search,
              ),
          )
        : sorted;
    const off = new Set(disabled);
    const inGame = sorted.filter((x) => !off.has(x.properties.id)).length;

    const remove = (station: StationPlace) => {
        const ids = new Set(addedIds(station));
        if (locked) {
            proposeStations({ remove: [...ids] });
            return;
        }
        customStations.set(
            customStations.get().filter((x) => !ids.has(String(x.id))),
        );
        disabledStations.set(
            disabled.filter((x) => x !== station.properties.id),
        );
    };

    const row = (station: StationPlace): ReactNode => {
        const id = station.properties.id;
        const on = !off.has(id);
        const name = String(extractStationLabel(station));
        // Again takes the map back there; the X above the map ends it
        const showIt = () => {
            const [lng, lat] = station.geometry.coordinates;
            panelSize.set("half");
            shownStation.set({ id, name, lat, lng });
        };
        return (
            <li
                key={id}
                className={cn(
                    "flex items-center",
                    marked?.id === id &&
                        "bg-accent shadow-[inset_3px_0_hsl(var(--ring))]",
                )}
            >
                <button
                    type="button"
                    aria-label={`Show ${name} on the map`}
                    aria-pressed={marked?.id === id}
                    className={cn(
                        "flex min-h-[52px] min-w-0 flex-1 items-center gap-3 py-1.5 pl-4 pr-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        !on && "text-muted-foreground",
                    )}
                    onClick={showIt}
                >
                    <MapPin aria-hidden className="size-5 shrink-0" />
                    <span className="min-w-0 flex-1 leading-tight">
                        <span
                            className={cn(
                                "block break-words text-[15px]",
                                !on && "line-through",
                            )}
                        >
                            {name}
                        </span>
                        <LineBadges
                            badges={badgesOf(station)}
                            all={marked?.id === id}
                            className="pt-0.5"
                        />
                        {waits.has(id) && <WaitingNote />}
                        {notes[id] && (
                            <span className="block text-[13px] text-muted-foreground">
                                {notes[id]}
                            </span>
                        )}
                    </span>
                </button>
                {addedIds(station).length > 0 && (
                    <button
                        type="button"
                        aria-label={`Remove ${name}`}
                        className={cn(actionClass, "shrink-0 px-2 text-[13px]")}
                        onClick={() => remove(station)}
                    >
                        Remove
                    </button>
                )}
                <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={`${name} in the game`}
                    className="flex min-h-[52px] shrink-0 items-center pl-2 pr-4 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    onClick={() =>
                        change(
                            on ? { off: [id] } : { on: [id] },
                            `${on ? "Leave out" : "Use"} ${name}`,
                        )
                    }
                >
                    <SwitchMark checked={on} />
                </button>
            </li>
        );
    };

    return (
        <section className="flex flex-col gap-2">
            <AddStation />
            {locked && (
                <p role="status" className="px-4 text-[13px]">
                    {waiting.length > 0
                        ? "Asked. The other side has to agree."
                        : "A game is running: the other side has to agree to a change."}
                </p>
            )}
            {error ? (
                <div className="flex items-center justify-between gap-2 px-4">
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
                <p role="status" className="px-4 text-[13px]">
                    Loading stations…
                </p>
            ) : (
                <>
                    <div className="flex items-center gap-1 pl-4 pr-2">
                        <p className="min-w-0 flex-1 text-[13px] font-semibold tabular-nums">
                            {inGame} of {sorted.length} in the game
                        </p>
                        <button
                            type="button"
                            className={cn(actionClass, "px-2 text-[13px]")}
                            disabled={inGame === sorted.length}
                            onClick={() => {
                                ask({ on: disabled }, "Use all stations", {
                                    kind: "reset",
                                });
                            }}
                        >
                            Enable all
                        </button>
                        <button
                            type="button"
                            className={cn(actionClass, "px-2 text-[13px]")}
                            disabled={inGame === 0}
                            onClick={() => {
                                ask(
                                    {
                                        off: sorted.map((x) => x.properties.id),
                                    },
                                    "Leave out all stations",
                                    { kind: "reset" },
                                );
                            }}
                        >
                            Disable all
                        </button>
                    </div>
                    <ServiceFilter
                        service={service}
                        waiting={waiting.map((r) => r.label)}
                        stations={sorted}
                        ask={ask}
                        row={row}
                    />
                    <SearchField
                        label="Search all stations"
                        value={search}
                        onChange={(value) => {
                            setSearch(value);
                            setShown(PAGE);
                        }}
                        className="mx-2"
                    />
                    <ul className="flex flex-col divide-y border-y bg-card empty:hidden">
                        {matches.slice(0, shown).map(row)}
                    </ul>
                    {matches.length === 0 && (
                        <p className="px-4 text-[13px]">
                            No station with that name.
                        </p>
                    )}
                    {matches.length > shown && (
                        <button
                            type="button"
                            className={cn(actionClass, "mx-2")}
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
