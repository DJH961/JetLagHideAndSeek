/** Choosing the stations of the game, before it starts. */
import { useStore } from "@nanostores/react";
import _ from "lodash";
import { MapPin } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";

import { shownStation } from "@/components/hider/stationsController";
import { actionClass, inputClass } from "@/components/hider/styles";
import { useLines } from "@/components/hider/useLines";
import { useAllStations } from "@/components/hider/useStationList";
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
            className="flex flex-wrap gap-2"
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
                disabled={!name.trim()}
            >
                Place on map
            </button>
            {locked && hiding && (
                <p className="w-full text-[13px]">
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
            <li key={id} className="flex items-center gap-1">
                <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={`${name} in the game`}
                    className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() =>
                        change(
                            on ? { off: [id] } : { on: [id] },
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
                        !on && "text-muted-foreground line-through",
                        marked?.id === id &&
                            "font-semibold underline underline-offset-4",
                    )}
                    onClick={showIt}
                >
                    {name}
                    <LineBadges
                        badges={badgesOf(station)}
                        all={marked?.id === id}
                        className="pt-0.5"
                    />
                    {waits.has(id) && <WaitingNote />}
                    {notes[id] && (
                        <span className="block text-[12px] text-muted-foreground">
                            {notes[id]}
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    aria-label={`Find ${name} on the map`}
                    className={cn(
                        "flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        marked?.id === id &&
                            "bg-primary text-primary-foreground hover:bg-primary",
                    )}
                    onClick={showIt}
                >
                    <MapPin aria-hidden className="size-5" />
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
            </li>
        );
    };

    return (
        <section className="flex flex-col gap-2">
            <h3 className="text-[17px] font-semibold">Stations of the game</h3>
            <AddStation />
            {locked && (
                <p role="status" className="text-[13px]">
                    {waiting.length > 0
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
                    <input
                        type="search"
                        className={inputClass}
                        placeholder="Name, line or tram"
                        aria-label="Search all stations"
                        value={search}
                        onChange={(e) => {
                            setSearch(e.target.value);
                            setShown(PAGE);
                        }}
                    />
                    <ul className="flex flex-col">
                        {matches.slice(0, shown).map(row)}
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
