/** One tap for a game by train: all train stations of the game area. */
import { useStore } from "@nanostores/react";
import _ from "lodash";
import { Check, TrainFront } from "lucide-react";
import { useState } from "react";

import { actionClass } from "@/components/hider/styles";
import { type AreaPack, packAt } from "@/lib/areas";
import {
    disabledStations,
    displayHidingZones,
    displayHidingZonesOptions,
    mergeDuplicates,
    useCustomStations,
} from "@/lib/context";
import { askStationsAndFilter } from "@/lib/game/askedFilter";
import { isLocked } from "@/lib/game/ledger";
import { packsHere } from "@/lib/game/localCurses";
import { proposeStations } from "@/lib/game/proposals";
import { markStationsChosen } from "@/lib/prepareArea";
import { cn } from "@/lib/utils";
import type { StationPlace } from "@/maps/api";
import { loadService } from "@/maps/service";
import { loadAllStations } from "@/maps/stations";
import { TRAIN_FILTERS, trainStationIds } from "@/maps/trainStations";

const timetableOf = ({ geometry }: StationPlace) => {
    const [lng, lat] = geometry.coordinates;
    return packAt(lat, lng, (x) => x.timetable)?.id;
};

/**
 * Those with trains, where a timetable tells; elsewhere every station and halt
 * of the map.
 */
const withTrains = async (stations: StationPlace[]) => {
    const wanted = new Set<string>();
    for (const [id, own] of Object.entries(
        _.groupBy(stations, (x) => timetableOf(x) ?? ""),
    )) {
        const found = id
            ? trainStationIds(own, await loadService(id))
            : own.map((x) => String(x.properties.id));
        found.forEach((x) => wanted.add(x));
    }
    return wanted;
};

/** Uses all stations with passenger trains and nothing else; their number. */
export const chooseTrains = async (packs: AreaPack[] = packsHere.get()) => {
    // Before anything changes, so that a failure leaves the game as it was
    for (const pack of packs.filter((x) => x.timetable)) {
        await loadService(pack.id);
    }
    const before = {
        zoneOptions: displayHidingZonesOptions.get(),
        useCustomStations: useCustomStations.get(),
    };
    const merged = mergeDuplicates.get();
    proposeStations({ zoneOptions: TRAIN_FILTERS, useCustomStations: false });
    mergeDuplicates.set(true);
    let stations: StationPlace[];
    let wanted: Set<string>;
    try {
        stations = await loadAllStations();
        wanted = await withTrains(stations);
        // Never leaves a game without stations
        if (!wanted.size) throw new Error("No train stations were found.");
    } catch (error) {
        proposeStations(before);
        mergeDuplicates.set(merged);
        throw error;
    }
    const disabled = disabledStations.get();
    const [on, off] = _.partition(
        stations.map((x) => x.properties.id),
        (id) => wanted.has(id),
    );
    askStationsAndFilter(
        {
            on: on.filter((id) => disabled.includes(id)),
            off: _.difference(off, disabled),
        },
        "All train stations",
        { kind: "reset" },
    );
    displayHidingZones.set(true);
    markStationsChosen();
    return wanted.size;
};

export const TrainPreset = () => {
    const pack = useStore(packsHere)[0];
    const locked = useStore(isLocked);
    const types = useStore(displayHidingZonesOptions);
    const custom = useStore(useCustomStations);
    const [state, setState] = useState<
        | { is: "idle" | "busy" }
        | { is: "done"; count: number }
        | { is: "failed"; why: string }
    >({ is: "idle" });
    // Elsewhere the kinds of stations say the same
    if (locked || !pack?.timetable) return null;
    const chosen = !custom && _.xor(types, TRAIN_FILTERS).length === 0;

    return (
        <section className="flex flex-col gap-1">
            <button
                type="button"
                className={cn(actionClass, "mx-2")}
                disabled={state.is === "busy"}
                onClick={() => {
                    setState({ is: "busy" });
                    chooseTrains().then(
                        (count) => setState({ is: "done", count }),
                        (error) =>
                            setState({
                                is: "failed",
                                why:
                                    error instanceof Error
                                        ? error.message
                                        : String(error),
                            }),
                    );
                }}
            >
                {state.is === "done" && chosen ? (
                    <Check aria-hidden className="size-4 shrink-0" />
                ) : (
                    <TrainFront aria-hidden className="size-4 shrink-0" />
                )}
                All stations with trains
            </button>
            <p role="status" className="px-4 text-[13px] text-muted-foreground">
                {state.is === "busy"
                    ? "Loading the stations…"
                    : state.is === "done"
                      ? `${state.count} stations in the game.`
                      : state.is === "failed"
                        ? `That did not work. ${state.why}`
                        : "Trains only. No bus, tram, funicular or museum railway."}
            </p>
        </section>
    );
};
