import { useStore } from "@nanostores/react";
import { LocateFixed, MapPin } from "lucide-react";
import { useEffect, useMemo } from "react";

import { distanceText } from "@/components/EndgameBanner";
import { OwnStopLines } from "@/components/stations/StopLines";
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
import { requestZone, withdrawRequest } from "@/lib/game/requests";
import type { HiderState } from "@/lib/hider";
import {
    metres,
    openZoneRequest,
    setZoneAgreed,
    zoneState,
} from "@/lib/hiderController";
import { cn } from "@/lib/utils";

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

/** The seekers learn that the hider asks, and nothing else. */
function AskForZone({
    inRoom,
    onAgreed,
}: {
    inRoom: boolean;
    onAgreed: () => void;
}) {
    return (
        <AlertDialog>
            <AlertDialogTrigger className={cn(actionClass, "shrink-0")}>
                {inRoom ? "Ask to change zone" : "Change"}
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {inRoom
                            ? "Ask to change your zone?"
                            : "Did the seekers agree?"}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {inRoom
                            ? "The seekers only see that you ask, not where you are or want to go."
                            : "The hiding time is over. Your zone only changes if the seekers agree. Don't tell them where."}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel className="h-11">
                        Cancel
                    </AlertDialogCancel>
                    <AlertDialogAction
                        className="h-11"
                        onClick={
                            inRoom
                                ? requestZone
                                : () => {
                                      setZoneAgreed(true);
                                      onAgreed();
                                  }
                        }
                    >
                        {inRoom ? "Ask" : "They agreed"}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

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
            <h3 className="break-words text-[15px] font-semibold">
                {one
                    ? `Hide at ${choice.name || "this station"}?`
                    : `Which stop at ${choice.name || "this station"} exactly?`}
            </h3>
            <p className="break-words text-[13px]" role="status">
                Nothing chosen yet.
                {station &&
                    ` ${[nameOf(station), station.detail].filter(Boolean).join(", ")} still counts.`}
            </p>
            <div className="grid grid-cols-2 gap-2">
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
            </div>
            {choice.stops.some((s) => / \d+ m /.test(s.detail ?? "")) && (
                <p className="text-[13px] text-muted-foreground">
                    Metres are from the middle of the station.
                </p>
            )}
            <div className="flex flex-wrap gap-2">
                {letteredStops(choice).map(({ stop, letter }) => (
                    <button
                        key={stop.id}
                        type="button"
                        className={cn(
                            stop.id === choice.nearest
                                ? primaryClass
                                : actionClass,
                            "grow",
                        )}
                        onClick={() => chooseStop(stop)}
                    >
                        <b>{letter}</b>
                        {stop.detail}
                        {stop.id === choice.nearest &&
                            (choice.tapped
                                ? " (nearest to your tap)"
                                : " (nearest to you)")}
                    </button>
                ))}
            </div>
        </section>
    );
}

export function StationSection({
    state,
    inRoom,
}: {
    state: HiderState;
    inRoom: boolean;
}) {
    const { stations, error, reload } = useStationList();
    const { changing, search, choice, near, finding, problem } =
        useStore(choosing);
    const zone = useStore(zoneState);
    const locked = zone !== "free" && zone !== "agreed";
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

    if (station && (!changing || locked)) {
        const change = () => {
            // Its other locations are the likely choice, if it is a station
            const place = stations?.find((x) =>
                stopsOf(x).some((stop) => stop.id === station.id),
            );
            startChange(place ? stationOf(place).name : "");
        };
        return (
            <section className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 break-words leading-tight">
                        <h3 className="text-[13px] text-muted-foreground">
                            Your station
                        </h3>
                        <p className="text-[15px]">
                            <b className="block">{nameOf(station)}</b>
                            {station.detail && (
                                <span className="text-[13px] text-muted-foreground">
                                    {station.detail}
                                </span>
                            )}
                        </p>
                    </div>
                    {!locked ? (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={change}
                        >
                            Change
                        </button>
                    ) : zone === "asked" ? (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => {
                                const open = openZoneRequest();
                                if (open) withdrawRequest(open.id);
                            }}
                        >
                            Withdraw
                        </button>
                    ) : (
                        <AskForZone inRoom={inRoom} onAgreed={change} />
                    )}
                </div>
                {zone !== "free" && (
                    <p className="text-[13px]" role="status">
                        {zone === "agreed"
                            ? "The seekers agreed. You can change your zone once."
                            : zone === "asked"
                              ? "Waiting for the seekers to agree to another zone."
                              : zone === "declined"
                                ? "The seekers said no to another zone."
                                : "Your zone is fixed now. Your spot in it is not."}
                    </p>
                )}
                <OwnStopLines stations={stations} id={station.id} />
            </section>
        );
    }

    const waits = finding || (near !== null && !error);
    return (
        <section className="flex flex-col gap-2">
            {station ? (
                <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 break-words text-[15px]">
                        <b>{nameOf(station)}</b> counts until you choose
                        another.
                    </p>
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0")}
                        onClick={() => {
                            // Without a room the next change is asked anew
                            setZoneAgreed(false);
                            stopChoosing();
                        }}
                    >
                        Keep it
                    </button>
                </div>
            ) : (
                <>
                    <h3 className="text-[15px] font-semibold">Your station</h3>
                    <p className="text-[15px]">
                        Choose the exact stop where you arrived. You then get
                        the answer to every question
                        {inRoom && " and the endgame warning"}.
                    </p>
                </>
            )}
            <div className="grid grid-cols-2 gap-2">
                <button
                    type="button"
                    className={actionClass}
                    onClick={findNearest}
                    disabled={waits}
                >
                    <LocateFixed className="size-4" aria-hidden />
                    {waits ? "Finding…" : "Nearest to me"}
                </button>
                <button
                    type="button"
                    className={actionClass}
                    onClick={tapStation}
                >
                    <MapPin className="size-4" aria-hidden />
                    Tap on the map
                </button>
            </div>
            <input
                type="search"
                className={inputClass}
                placeholder="Search station by name"
                aria-label="Search station by name"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
            />
            {problem && <Warning>{problem}</Warning>}
            {error ? (
                <div className="flex items-center justify-between gap-2">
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
                        className="text-[13px] text-muted-foreground"
                        role="status"
                    >
                        Loading stations…
                    </p>
                )
            )}
            {search.trim() && stations && (
                <ul className="flex flex-col divide-y divide-border">
                    {matches.slice(0, 20).map((match) => (
                        <li key={match.id}>
                            <button
                                type="button"
                                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-1 text-left text-[15px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() => choose(match)}
                            >
                                <b className="min-w-0 break-words">
                                    {match.name || "Unnamed stop"}
                                </b>
                                <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                                    {state.spot &&
                                        distanceText(metres(state.spot, match))}
                                    {match.stops.length > 1 &&
                                        ` ${match.stops.length} stops`}
                                </span>
                            </button>
                        </li>
                    ))}
                    {matches.length === 0 && (
                        <li className="py-2 text-[13px]">
                            No station with that name.
                        </li>
                    )}
                    {matches.length > 20 && (
                        <li className="py-2 text-[13px] text-muted-foreground">
                            {matches.length - 20} more. Type more of the name.
                        </li>
                    )}
                </ul>
            )}
        </section>
    );
}
