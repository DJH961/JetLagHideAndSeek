/** What the answers ruled out, closed until someone wants to check it. */
import { useStore } from "@nanostores/react";
import _ from "lodash";
import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
    findRuledOut,
    type RuledOut,
    type RuledOutGroup,
    type RuledOutStation,
} from "@/components/hider/ruledOut";
import {
    shownStation,
    zoneStatus,
} from "@/components/hider/stationsController";
import { actionClass } from "@/components/hider/styles";
import { panelSize } from "@/lib/appearance";
import { displayHidingZones, trainStations } from "@/lib/context";
import { numbers } from "@/lib/numbering";
import { curseTitle } from "@/lib/questionStyle";
import { questionTitle } from "@/lib/share/send";
import { cn } from "@/lib/utils";
import type { StationPlace } from "@/maps/api";
import { extractStationLabel } from "@/maps/geo-utils";
import type { Badge } from "@/maps/stopLines";

import { LineBadges } from "./StopLines";

/** Rows of one question drawn at first. */
const PAGE = 50;

const nameOf = (place: StationPlace) => String(extractStationLabel(place));

/** Follows the list of stations still possible; null until worked out. */
const useRuledOut = () => {
    const circles = useStore(trainStations);
    const { state } = useStore(zoneStatus);
    const on = useStore(displayHidingZones);
    const [found, setFound] = useState<RuledOut | null>(null);
    useEffect(() => {
        if (!on) return setFound(null);
        // The last result stays until the list itself is ready
        if (state !== "idle") return;
        const controller = new AbortController();
        findRuledOut(circles, controller.signal)
            .then((next) => !controller.signal.aborted && setFound(next))
            .catch((error) => {
                if (controller.signal.aborted) return;
                console.log("Error in ruled out stations:", error);
                setFound(null);
            });
        return () => controller.abort();
    }, [circles, state, on]);
    return found;
};

type RowProps = { badgesOf: (station: StationPlace) => Badge[] };

function Row({
    station: { place, earlier },
    badgesOf,
}: RowProps & { station: RuledOutStation }) {
    const shown = useStore(shownStation)?.id === place.properties.id;
    const numberOf = useStore(numbers);
    const name = nameOf(place);
    return (
        <li>
            <button
                type="button"
                aria-pressed={shown}
                onClick={() => {
                    // Half height leaves the map in sight
                    panelSize.set("half");
                    const [lng, lat] = place.geometry.coordinates;
                    shownStation.set(
                        shown
                            ? null
                            : { id: place.properties.id, name, lat, lng },
                    );
                }}
                className={cn(
                    "min-h-11 w-full break-words rounded-md px-1 py-1.5 text-left text-[17px] font-semibold leading-tight text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    shown && "underline underline-offset-4",
                )}
            >
                {name}
                {earlier && (
                    <span className="block text-xs font-normal tabular-nums">
                        Station itself out since{" "}
                        {curseTitle(earlier) ??
                            `question ${numberOf.get(earlier.key)}`}
                    </span>
                )}
                <LineBadges
                    badges={badgesOf(place)}
                    all={shown}
                    className="pt-0.5"
                />
            </button>
        </li>
    );
}

function Rows({
    group: { question, stations },
    badgesOf,
}: RowProps & { group: RuledOutGroup }) {
    const numberOf = useStore(numbers);
    const [shown, setShown] = useState(PAGE);
    const sorted = useMemo(
        () => _.sortBy(stations, (x) => nameOf(x.place).toLowerCase()),
        [stations],
    );
    return (
        <div className="pb-2">
            <h4 className="break-words px-1 py-1 text-xs text-muted-foreground tabular-nums">
                {curseTitle(question) ??
                    `Question ${numberOf.get(question.key)}: ${questionTitle(question)}`}{" "}
                ({stations.length})
            </h4>
            <ul className="flex flex-col">
                {sorted.slice(0, shown).map((station) => (
                    <Row
                        key={station.place.properties.id}
                        station={station}
                        badgesOf={badgesOf}
                    />
                ))}
            </ul>
            {sorted.length > shown && (
                <button
                    type="button"
                    className={cn(actionClass, "w-full")}
                    onClick={() => setShown(shown + PAGE)}
                >
                    Show more ({sorted.length - shown} left)
                </button>
            )}
        </div>
    );
}

function Section({
    title,
    note,
    groups,
    badgesOf,
}: RowProps & { title: string; note: string; groups: RuledOutGroup[] }) {
    const [open, setOpen] = useState(false);
    const total = _.sumBy(groups, (x) => x.stations.length);
    if (total === 0) return null;
    return (
        <section className="border-t border-border pt-1">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="flex min-h-11 w-full items-center gap-1.5 rounded-md px-1 text-left text-[15px] text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <span className="min-w-0 tabular-nums">
                    {title} ({total})
                </span>
                <ChevronDown
                    aria-hidden
                    className={cn("size-4 shrink-0", open && "rotate-180")}
                />
            </button>
            {open && (
                <>
                    <p className="px-1 pb-1 text-[13px]">{note}</p>
                    {groups.map((group) => (
                        <Rows
                            key={group.question.key}
                            group={group}
                            badgesOf={badgesOf}
                        />
                    ))}
                </>
            )}
        </section>
    );
}

export function RuledOutStations({
    badgesOf,
    matches,
}: RowProps & {
    /** The line and the search of the list above count here too. */
    matches: (station: StationPlace) => boolean;
}) {
    const found = useRuledOut();
    const [byLocation, fully] = useMemo(
        () =>
            [found?.byLocation ?? [], found?.fully ?? []].map((groups) =>
                groups
                    .map((group) => ({
                        ...group,
                        stations: group.stations.filter((x) =>
                            matches(x.place),
                        ),
                    }))
                    .filter((group) => group.stations.length > 0),
            ),
        [found, matches],
    );
    return (
        <>
            <Section
                title="Ruled out by station location"
                note="The station does not fit an answer, but part of its zone is still open. Check these if an answer came from the hider's own spot."
                groups={byLocation}
                badgesOf={badgesOf}
            />
            <Section
                title="Ruled out fully"
                note="No part of the zone is left."
                groups={fully}
                badgesOf={badgesOf}
            />
        </>
    );
}
