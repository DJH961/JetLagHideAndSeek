/** The lines of a stop as badges, wherever one stop is shown. */
import { useStore } from "@nanostores/react";
import { X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { shownStation } from "@/components/hider/stationsController";
import { useLines } from "@/components/hider/useLines";
import { useAllStations } from "@/components/hider/useStationList";
import { LineBadge } from "@/components/LineBadge";
import { panel, panelSize } from "@/lib/appearance";
import { hider } from "@/lib/hider";
import { cn } from "@/lib/utils";
import type { StationPlace } from "@/maps/api";
import { allStops, extractStationLabel } from "@/maps/geo-utils";
import { type Line, linesAt } from "@/maps/lines";
import { inLuxembourg } from "@/maps/luxembourg";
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

/** Room for badges beside a switch or a button, on the narrowest phone. */
const ROW_WIDTH = 210;

const isoToday = () => new Date().toLocaleDateString("sv-SE");

/** The timetable, loaded only for a stop in Luxembourg. */
const useTimetable = (place: StationPlace | undefined) => {
    const here = useMemo(() => {
        if (!place) return false;
        const [lng, lat] = place.geometry.coordinates;
        return inLuxembourg(lat, lng);
    }, [place]);
    const [data, setData] = useState<ServiceData | null>(null);
    useEffect(() => {
        // Without it the map's lines are shown
        if (here) loadService().then(setData, () => {});
    }, [here]);
    return here ? data : null;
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
const openLine = (badge: Badge) => {
    focusedLine.set(badge);
    panelSize.set("half");
    panel.set("stations");
};

export function LineBadges({
    badges,
    all,
    onPick,
    className,
}: {
    badges: Badge[];
    /** Every line, also over several rows and those not running. */
    all?: boolean;
    onPick?: (badge: Badge) => void;
    className?: string;
}) {
    const onDay = badges.filter((x) => !x.off);
    // Where nothing runs that day, the dimmed lines still tell something
    const running = all || !onDay.length ? badges : onDay;
    const count = all ? running.length : fitting(running, ROW_WIDTH);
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
                    <LineBadge line={{ ref: text, color: badge.color }} />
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

function Strip({ id }: { id: string }) {
    const { stations } = useAllStations();
    const { lines } = useLines();
    const badgesOf = useStopLines(stations, lines);
    // A hider has no list of stops to go to
    const hiding = useStore(hider).enabled;
    const station = stations?.find((x) =>
        allStops([x]).some((stop) => stop.properties.id === id),
    );
    if (!station) return null;
    const badges = badgesOf(station);
    if (!badges.length) return null;
    return (
        <section
            aria-label="Lines of the stop"
            className="flex items-start gap-2 border-b bg-background px-3 py-1"
        >
            <div className="max-h-24 min-w-0 flex-1 overflow-y-auto">
                <p className="truncate text-[13px] font-semibold">
                    {extractStationLabel(station)}
                </p>
                <LineBadges
                    badges={badges}
                    all
                    onPick={hiding ? undefined : openLine}
                />
            </div>
            <button
                type="button"
                aria-label="Close the lines"
                className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => shownStation.set(null)}
            >
                <X className="size-5" aria-hidden />
            </button>
        </section>
    );
}

/** Over the map, for the stop which was tapped. */
export function StopStrip() {
    const shown = useStore(shownStation);
    return shown ? <Strip id={shown.id} /> : null;
}

/** For the hider at their own station; worked out on this phone alone. */
export function OwnStopLines({
    stations,
    id,
}: {
    stations: StationPlace[] | null;
    id: string;
}) {
    const { lines } = useLines();
    const badgesOf = useStopLines(stations, lines);
    const station = stations?.find((x) =>
        allStops([x]).some((stop) => stop.properties.id === id),
    );
    if (!station) return null;
    return <LineBadges badges={badgesOf(station)} all className="pt-1" />;
}
