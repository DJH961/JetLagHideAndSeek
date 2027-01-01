import { useStore } from "@nanostores/react";
import { useEffect, useMemo } from "react";

import { distanceText } from "@/components/EndgameBanner";
import { LocateFixed, MapPin, TrainFront, Trash2 } from "@/components/icons";
import { Heading, Pair, Row, Rows } from "@/components/tabs/parts";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { noGps } from "@/lib/gps";
import { hider, type HiderState } from "@/lib/hider";
import {
    isFixed,
    metres,
    removeHidingPlace,
    zoneState,
} from "@/lib/hiderController";
import { resetPages } from "@/lib/panelPages";
import { cn } from "@/lib/utils";
import type { StationPlace } from "@/maps/api";

import {
    back,
    type Choice,
    choose,
    chooseStop,
    choosing,
    findNearest,
    letteredStops,
    setSearch,
    settle,
    startChange,
    stopChoosing,
    tapStation,
} from "./stationChoice";
import { actionClass, inputClass, primaryClass } from "./styles";
import { stationOf, stopsOf, useStationList } from "./useStationList";
import { Warning } from "./Warning";

type Station = NonNullable<HiderState["station"]>;

const nameOf = (station: Station) => station.name || "Unnamed stop";

/** Which of a station's locations; nothing counts until one is tapped. */
function ExactStop({
    choice,
    station,
}: {
    choice: Choice;
    station: Station | null;
}) {
    const one = choice.stops.length === 1;
    return (
        <section className="flex flex-col gap-2">
            <Heading big plain>
                {one
                    ? `Hide at ${choice.name || "this station"}?`
                    : `Which stop at ${choice.name || "this station"} exactly?`}
            </Heading>
            <p className="break-words px-4 text-[13px]" role="status">
                Nothing chosen yet.
                {station &&
                    ` ${[nameOf(station), station.detail].filter(Boolean).join(", ")} still counts.`}
            </p>
            <Rows label="Exact stops">
                {letteredStops(choice).map(({ stop, letter }) => (
                    <Row
                        key={stop.id}
                        strong
                        lead={
                            <span
                                aria-hidden
                                className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-[13px] font-semibold text-primary-foreground"
                            >
                                {letter}
                            </span>
                        }
                        title={stop.detail}
                        value={
                            stop.id === choice.nearest && (
                                <span className="font-semibold text-foreground">
                                    {choice.tapped
                                        ? "Nearest to your tap"
                                        : "Nearest to you"}
                                </span>
                            )
                        }
                        onClick={() => chooseStop(stop)}
                    />
                ))}
            </Rows>
            {choice.stops.some((s) => / \d+ m /.test(s.detail ?? "")) && (
                <p className="px-4 text-[13px] text-muted-foreground">
                    Meters are from the middle of the station.
                </p>
            )}
            <Pair className="mx-2">
                <button type="button" className={actionClass} onClick={back}>
                    Back
                </button>
                <button
                    type="button"
                    className={actionClass}
                    onClick={tapStation}
                >
                    <MapPin className="size-4" aria-hidden />
                    Tap on the map
                </button>
            </Pair>
        </section>
    );
}

/** Its other locations are the likely choice, if it is a station. */
export const changeStation = (
    station: Station,
    stations: StationPlace[] | null,
) => {
    const place = stations?.find((x) =>
        stopsOf(x).some((stop) => stop.id === station.id),
    );
    startChange(place ? stationOf(place).name : "");
};

/** Back to nothing chosen, until the zone is fixed. */
function RemovePlace() {
    const free = useStore(zoneState) === "free";
    const { station, spot } = useStore(hider);
    if (!free || !(station || spot)) return null;
    return (
        <AlertDialog>
            <AlertDialogTrigger className={cn(actionClass, "mx-2")}>
                <Trash2 className="size-4" aria-hidden />
                Remove hiding place
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        Remove your hiding place?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        Station, zone and spot go. You can choose another any
                        time.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel className="h-11">Keep</AlertDialogCancel>
                    <AlertDialogAction
                        className="h-11"
                        onClick={() => {
                            stopChoosing();
                            removeHidingPlace();
                            resetPages("hider");
                        }}
                    >
                        Remove
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

/** Choosing the station; what counts already is on "My place". */
export function StationSection({
    state,
    inRoom,
}: {
    state: HiderState;
    inRoom: boolean;
}) {
    const { stations, error, reload } = useStationList();
    const { search, choice, near, finding, problem } = useStore(choosing);
    const zone = useStore(zoneState);
    const locked = isFixed(zone);
    const without = useStore(noGps);
    const { station } = state;

    useEffect(() => {
        if (stations) settle(stations);
    }, [near, stations]);

    // The hiding time may end in the middle of choosing
    useEffect(() => {
        if (locked) stopChoosing();
    }, [locked]);

    const matches = useMemo(() => {
        const plain = (text: string) =>
            text
                .normalize("NFD")
                .replace(/\p{Diacritic}/gu, "")
                .toLowerCase();
        const wanted = plain(search.trim());
        if (!wanted || !stations) return [];
        const found = stations
            .map((place) => ({ ...stationOf(place), stops: stopsOf(place) }))
            .filter((s) => plain(s.name).includes(wanted));
        const { spot } = state;
        if (spot) found.sort((a, b) => metres(spot, a) - metres(spot, b));
        return found;
    }, [search, stations, state.spot]);

    if (choice && !locked) {
        return <ExactStop choice={choice} station={station} />;
    }

    const waits = finding || (near !== null && !error);
    return (
        <section className="flex flex-col gap-2">
            {station ? (
                <Rows>
                    <Row
                        icon={TrainFront}
                        strong
                        title={nameOf(station)}
                        hint="Counts until you choose another"
                        end={
                            <button
                                type="button"
                                className={actionClass}
                                onClick={stopChoosing}
                            >
                                Keep it
                            </button>
                        }
                    />
                </Rows>
            ) : (
                <div>
                    <Heading big plain>
                        Where do you hide?
                    </Heading>
                    <p className="px-4 text-[13px] text-muted-foreground">
                        Choose the exact stop where you arrived. You then get
                        the answer to every question
                        {inRoom && " and the endgame warning"}.
                    </p>
                </div>
            )}
            <Pair className="mx-2">
                {!without && (
                    <button
                        type="button"
                        className={station ? actionClass : primaryClass}
                        onClick={findNearest}
                        disabled={waits}
                    >
                        <LocateFixed className="size-4" aria-hidden />
                        {waits ? "Finding…" : "Nearest to me"}
                    </button>
                )}
                <button
                    type="button"
                    className={without && !station ? primaryClass : actionClass}
                    onClick={tapStation}
                >
                    <MapPin className="size-4" aria-hidden />
                    Tap on the map
                </button>
            </Pair>
            <div className="mx-2">
                <input
                    type="search"
                    className={inputClass}
                    placeholder="Search station by name"
                    aria-label="Search station by name"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
            </div>
            {problem && (
                <div className="mx-2">
                    <Warning>{problem}</Warning>
                </div>
            )}
            {error ? (
                <div className="flex items-center justify-between gap-2 px-4">
                    <p className="text-[13px]" role="status">
                        Could not load stations. {error}
                    </p>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={reload}
                    >
                        Retry
                    </button>
                </div>
            ) : (
                !stations && (
                    <p
                        className="px-4 text-[13px] text-muted-foreground"
                        role="status"
                    >
                        Loading stations…
                    </p>
                )
            )}
            {search.trim() && stations && matches.length > 0 && (
                <Rows label="Stations found">
                    {matches.slice(0, 20).map((match) => (
                        <Row
                            key={match.id}
                            strong
                            title={match.name || "Unnamed stop"}
                            hint={
                                match.stops.length > 1 &&
                                `${match.stops.length} stops`
                            }
                            value={
                                state.spot &&
                                distanceText(metres(state.spot, match))
                            }
                            onClick={() => choose(match)}
                        />
                    ))}
                </Rows>
            )}
            {search.trim() && stations && matches.length === 0 && (
                <p className="px-4 text-[13px]">No station with that name.</p>
            )}
            {matches.length > 20 && (
                <p className="px-4 text-[13px] text-muted-foreground">
                    {matches.length - 20} more. Type more of the name.
                </p>
            )}
            <RemovePlace />
        </section>
    );
}
