/** The lines of a stop as badges, wherever one stop is shown. */
import { useStore } from "@nanostores/react";
import { useEffect, useMemo, useState } from "react";

import { hideAt } from "@/components/hider/stationChoice";
import {
    selectedStation,
    shownStation,
} from "@/components/hider/stationsController";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { useLines } from "@/components/hider/useLines";
import { useAllStations } from "@/components/hider/useStationList";
import { ScanSearch, X } from "@/components/icons";
import { LineBadge } from "@/components/LineBadge";
import { panel, showColourWords } from "@/lib/appearance";
import { packAt } from "@/lib/areas";
import { colourName } from "@/lib/colourName";
import { disabledStations, trainStations } from "@/lib/context";
import { hider } from "@/lib/hider";
import { zoneState } from "@/lib/hiderController";
import { openPage, pageOf, panelPages } from "@/lib/panelPages";
import { cn } from "@/lib/utils";
import type { StationPlace } from "@/maps/api";
import { allStops, extractStationLabel } from "@/maps/geo-utils";
import { type Line, linesAt } from "@/maps/lines";
import {
    loadService,
    matchStations,
    type ServiceData,
    serviceFilter,
} from "@/maps/service";
import {
    type Badge,
    fitting,
    focusedLine,
    mergeBadges,
    stopBadges,
} from "@/maps/stopLines";

import { searchZone } from "./stationActions";

/** Room for badges beside a switch or a button, on the narrowest phone. */
const ROW_WIDTH = 190;
/** Two buttons and the edges of the row, at the usual size of the text. */
const BESIDE = 136;
/** Badges grow with the text, so the room for them is in its size. */
const roomFor = (buttons: boolean) => {
    if (!buttons) return ROW_WIDTH;
    const { fontSize } = getComputedStyle(document.documentElement);
    const scale = parseFloat(fontSize) / 16 || 1;
    return Math.min(ROW_WIDTH, window.innerWidth / scale - BESIDE);
};

const isoToday = () => new Date().toLocaleDateString("sv-SE");

/** The area's timetable, loaded only for a stop within it. */
const useTimetable = (place: StationPlace | undefined) => {
    const pack = useMemo(() => {
        if (!place) return undefined;
        const [lng, lat] = place.geometry.coordinates;
        return packAt(lat, lng, (x) => x.timetable)?.id;
    }, [place]);
    const [loaded, setLoaded] = useState<[string, ServiceData] | null>(null);
    useEffect(() => {
        // Without it the map's lines are shown
        if (pack)
            loadService(pack).then(
                (data) => setLoaded([pack, data]),
                () => {},
            );
    }, [pack]);
    return loaded && loaded[0] === pack ? loaded[1] : null;
};

/** The lines of a station. Nothing waits for them. */
export function useStopLines(
    stations: StationPlace[] | null,
    lines: Line[] | null,
) {
    const data = useTimetable(stations?.[0]);
    const { day } = useStore(serviceFilter);
    const when = day && day >= isoToday() ? day : isoToday();
    return useMemo(() => {
        const known = new WeakMap<StationPlace, Badge[]>();
        return (station: StationPlace) => {
            let found = known.get(station);
            if (!found) {
                const at = data
                    ? matchStations([station], data).get(
                          String(station.properties.id),
                      )!
                    : [];
                found = mergeBadges(
                    data ? stopBadges(data, at, when) : [],
                    linesAt(lines ?? [], station).map(
                        ({ id, ref, mode, color }) => ({
                            id,
                            ref,
                            mode,
                            color,
                        }),
                    ),
                );
                known.set(station, found);
            }
            return found;
        };
    }, [data, lines, when]);
}

/** Looks at one line: its stops in the list and its way on the map. */
export const openLine = (badge: Badge) => {
    focusedLine.set(badge);
    openPage("stations", "line", "half");
};

/** For a hider still free to choose: what hides them at this station. */
export const useHideHere = (station: StationPlace | undefined) => {
    const hiding = useStore(hider).enabled;
    const zone = useStore(zoneState);
    const disabled = useStore(disabledStations);
    if (
        !hiding ||
        !station ||
        disabled.includes(station.properties.id) ||
        (zone !== "free" && zone !== "agreed")
    )
        return null;
    return () => {
        shownStation.set(null);
        selectedStation.set("");
        hideAt(station);
    };
};

export function LineBadges({
    badges,
    all,
    buttons = false,
    onPick,
    className,
}: {
    badges: Badge[];
    /** Whether the row also has buttons, which take some of the room. */
    buttons?: boolean;
    /** Every line, also over several rows and those not running. */
    all?: boolean;
    onPick?: (badge: Badge) => void;
    className?: string;
}) {
    const words = useStore(showColourWords);
    const colors = badges.map((x) => x.color);
    const onDay = badges.filter((x) => !x.off);
    // Where nothing runs that day, the dimmed lines still tell something
    const running = all || !onDay.length ? badges : onDay;
    const count = all
        ? running.length
        : fitting(
              running,
              roomFor(buttons),
              words ? (x) => colourName(x.color, colors) : undefined,
          );
    if (!running.length) return null;
    return (
        <span
            className={cn(
                "flex items-center gap-1",
                all ? "flex-wrap" : "overflow-hidden",
                className,
            )}
        >
            {running.slice(0, count).map((badge) => {
                const text = badge.school ? `${badge.ref} school` : badge.ref;
                const face = (
                    <LineBadge
                        line={{ ref: text, color: badge.color }}
                        among={colors}
                        // A row of one line has no room for words beside
                        stacked={!all}
                    />
                );
                return onPick ? (
                    <button
                        key={badge.id}
                        type="button"
                        aria-label={`Stops of ${badge.mode} ${text}${badge.off ? ", not running that day" : ""}`}
                        className={cn(
                            "flex min-h-11 min-w-11 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            badge.off && "opacity-40",
                        )}
                        onClick={() => onPick(badge)}
                    >
                        {face}
                    </button>
                ) : (
                    <span
                        key={badge.id}
                        className={cn("flex", badge.off && "opacity-40")}
                    >
                        {face}
                    </span>
                );
            })}
            {running.length > count && (
                <span className="shrink-0 text-[13px] font-normal text-muted-foreground">
                    +{running.length - count}
                </span>
            )}
        </span>
    );
}

function Strip({ id, name }: { id: string; name: string }) {
    const { stations } = useAllStations();
    const { lines } = useLines();
    const badgesOf = useStopLines(stations, lines);
    // A hider has no list of stops to go to
    const hiding = useStore(hider).enabled;
    const station = stations?.find((x) =>
        allStops([x]).some((stop) => stop.properties.id === id),
    );
    const badges = station ? badgesOf(station) : [];
    const hideHere = useHideHere(station);
    const possible = useStore(trainStations);
    // On the free map the offer below it says the same
    const canSearch =
        useStore(panel) !== "map" &&
        !hiding &&
        !!station &&
        possible.some(
            (x) => x.properties.properties.id === station.properties.id,
        );
    // For a hider this is the only way back on the map, so always there
    if (!hiding && !badges.length && !canSearch) return null;
    const close = () => {
        shownStation.set(null);
        if (hiding) selectedStation.set("");
    };
    return (
        <section
            aria-label="Lines of the stop"
            className="flex items-start gap-2 border-b bg-background px-3 py-1"
        >
            <div className="max-h-24 min-w-0 flex-1 overflow-y-auto">
                <p className="truncate text-[13px] font-semibold">
                    {station ? extractStationLabel(station) : name}
                </p>
                <LineBadges
                    badges={badges}
                    all
                    onPick={hiding ? undefined : openLine}
                />
            </div>
            {canSearch && (
                <button
                    type="button"
                    aria-label={`Search the zone of ${extractStationLabel(station)}`}
                    className={cn(primaryClass, "shrink-0")}
                    onClick={() => searchZone(station.properties.id)}
                >
                    <ScanSearch className="size-4" aria-hidden />
                    Search
                </button>
            )}
            {hideHere && (
                <button
                    type="button"
                    className={cn(actionClass, "shrink-0")}
                    onClick={hideHere}
                >
                    Hide here
                </button>
            )}
            <button
                type="button"
                aria-label={hiding ? "Close this station" : "Close the lines"}
                className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={close}
            >
                <X className="size-5" aria-hidden />
            </button>
        </section>
    );
}

/** Over the map, for the stop which was tapped. */
export function StopStrip() {
    const shown = useStore(shownStation);
    const page = pageOf("stations", useStore(panelPages));
    // Its page says all this already
    const twice = useStore(panel) === "stations" && page === "station";
    return shown && !twice ? <Strip id={shown.id} name={shown.name} /> : null;
}

/** The first lines of the hider's own station, for its sign. */
export function OwnBadges({ id }: { id: string }) {
    const { stations } = useAllStations();
    const { lines } = useLines();
    const badgesOf = useStopLines(stations, lines);
    const station = stations?.find((x) =>
        allStops([x]).some((stop) => stop.properties.id === id),
    );
    const all = station ? badgesOf(station) : [];
    const running = all.filter((x) => !x.off);
    const badges = running.length ? running : all;
    const shown = badges.slice(0, 2);
    return (
        <>
            {shown.map((badge, i) => (
                <span
                    key={badge.id}
                    className={cn("flex", i > 0 && "max-[359px]:hidden")}
                >
                    <LineBadge
                        line={badge}
                        among={badges.map((x) => x.color)}
                        stacked
                    />
                </span>
            ))}
            {badges.length > shown.length && (
                <span className="text-xs tabular-nums max-[359px]:hidden">
                    +{badges.length - shown.length}
                </span>
            )}
        </>
    );
}
