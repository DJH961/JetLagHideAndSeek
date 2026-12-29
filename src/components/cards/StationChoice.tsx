import * as turf from "@turf/turf";
import { useMemo, useState } from "react";

import { inputClass } from "@/components/hider/styles";
import { stopsOf, useStationList } from "@/components/hider/useStationList";
import { formatDistance } from "@/lib/edition";
import { extractStationName } from "@/maps/geo-utils";

import { BUTTON, useDisplayUnit } from "./shared";

/**
 * Which station the question is asked from, ruled out or not. The pin goes
 * there, so that every phone takes the same one as the nearest.
 */
export const StationChoice = ({
    type,
    at,
    onPick,
}: {
    /** The type of question. */
    type: string;
    at: { lat: number; lng: number };
    onPick: (station: { lat: number; lng: number }) => void;
}) => {
    const [open, setOpen] = useState(false);
    return (
        <div className="flex flex-col gap-2">
            <button
                type="button"
                className={`${BUTTON} self-start`}
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
                {open ? "Close the list" : "Choose another station"}
            </button>
            {open && (
                <StationList
                    type={type}
                    at={at}
                    onPick={(station) => {
                        setOpen(false);
                        onPick(station);
                    }}
                />
            )}
        </div>
    );
};

const StationList = ({
    type,
    at,
    onPick,
}: Parameters<typeof StationChoice>[0]) => {
    const { stations, error, reload } = useStationList();
    const unit = useDisplayUnit();
    const [query, setQuery] = useState("");

    const all = useMemo(
        () =>
            (stations ?? [])
                .filter((x) => extractStationName(x))
                .map((x) => {
                    // The stop closest to the pin stands for the station
                    const [stop] = stopsOf(x)
                        .map((s) => ({
                            ...s,
                            // As the answer goes by the name of the stop
                            name: s.name || String(extractStationName(x)),
                            away: turf.distance(
                                [at.lng, at.lat],
                                [s.lng, s.lat],
                                { units: "meters" },
                            ),
                        }))
                        .sort((a, b) => a.away - b.away);
                    return stop;
                })
                .sort((a, b) => a.away - b.away),
        [stations, at.lat, at.lng],
    );

    if (!stations) {
        return (
            <div className="flex items-center justify-between gap-2 text-[15px]">
                <p role="status">
                    {error ? "Stations did not load." : "Loading stations…"}
                </p>
                {error && (
                    <button type="button" className={BUTTON} onClick={reload}>
                        Try again
                    </button>
                )}
            </div>
        );
    }
    const typed = query.trim().toLowerCase();
    const list = all.filter((x) => x.name.toLowerCase().includes(typed));
    return (
        <>
            <input
                type="search"
                className={inputClass}
                aria-label="Name of the station"
                placeholder="Station"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
            />
            <ul className="flex max-h-[32dvh] flex-col divide-y divide-border overflow-y-auto">
                {list.map((station) => (
                    <li key={station.id} className="flex">
                        <button
                            type="button"
                            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            onClick={() =>
                                onPick({ lat: station.lat, lng: station.lng })
                            }
                        >
                            <span className="min-w-0 flex-1 truncate">
                                {station.name}
                            </span>
                            <span className="shrink-0 pr-1 text-[13px] tabular-nums text-muted-foreground">
                                {type === "same-length-station" &&
                                    `${station.name.length} characters, `}
                                {formatDistance({
                                    value: turf.convertLength(
                                        station.away,
                                        "meters",
                                        unit,
                                    ),
                                    unit,
                                })}
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
            {list.length === 0 && (
                <p className="text-[13px]">No station with this name.</p>
            )}
        </>
    );
};
