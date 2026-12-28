/** One tap for a game by train across all of Luxembourg. */
import { useStore } from "@nanostores/react";
import _ from "lodash";
import { Check, TrainFront } from "lucide-react";
import { useState } from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import {
    disabledStations,
    displayHidingZones,
    displayHidingZonesOptions,
    mergeDuplicates,
    useCustomStations,
} from "@/lib/context";
import { askStationsAndFilter } from "@/lib/game/askedFilter";
import { isLocked } from "@/lib/game/ledger";
import { playedIn } from "@/lib/game/localCurses";
import { proposeStations } from "@/lib/game/proposals";
import { markStationsChosen } from "@/lib/prepareArea";
import { TRAIN_FILTERS, trainStationIds } from "@/maps/luxembourgTrains";
import { loadService } from "@/maps/service";
import { loadAllStations } from "@/maps/stations";

/** Uses all stations with passenger trains and nothing else; their number. */
export const chooseTrains = async () => {
    const data = await loadService();
    proposeStations({ zoneOptions: TRAIN_FILTERS, useCustomStations: false });
    mergeDuplicates.set(true);
    const stations = await loadAllStations();
    const wanted = trainStationIds(stations, data);
    // Never leaves a game without stations
    if (!wanted.size) throw new Error("No train stations were found.");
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
    const where = useStore(playedIn);
    const locked = useStore(isLocked);
    const types = useStore(displayHidingZonesOptions);
    const custom = useStore(useCustomStations);
    const [state, setState] = useState<
        | { is: "idle" | "busy" }
        | { is: "done"; count: number }
        | { is: "failed"; why: string }
    >({ is: "idle" });
    if (where !== "country" || locked) return null;
    const chosen = !custom && _.xor(types, TRAIN_FILTERS).length === 0;

    return (
        <section className="flex flex-col gap-1">
            <button
                type="button"
                className={chosen ? actionClass : primaryClass}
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
                All train stations of Luxembourg
            </button>
            <p role="status" className="text-[13px] text-muted-foreground">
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
