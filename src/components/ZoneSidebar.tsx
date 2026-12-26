import { persistentAtom } from "@nanostores/persistent";
import { useStore } from "@nanostores/react";
import _ from "lodash";
import { ChevronDown, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";

import {
    customStations,
    disabledStations,
    displayHidingZones,
    displayHidingZonesOptions,
    displayHidingZonesStyle,
    includeDefaultStations,
    mergeDuplicates,
    trainStations,
    useCustomStations,
} from "@/lib/context";
import { cn } from "@/lib/utils";
import { parseCustomStationsFromText, type StationCircle } from "@/maps/api";
import { allStops, extractStationLabel } from "@/maps/geo-utils";
import {
    type Line,
    type LineMode,
    linesAt,
    loadLines,
    loadStopOrder,
} from "@/maps/lines";

import {
    cancelSelection,
    cancelZones,
    type LoadStatus,
    retrySelection,
    retryZones,
    selectedStation,
    selectionNotices,
    selectionStatus,
    startStationsController,
    zoneNotices,
    zoneStatus,
} from "./hider/stationsController";
import { actionClass, boxClass, checkClass, inputClass } from "./hider/styles";
import { kindOf, useStationList } from "./hider/useStationList";

// Imported with the app, so zones are found while the panel is closed
startStationsController();

/** Plain names for the OpenStreetMap filters behind them. */
const STATION_TYPES: { name: string; filters: string[] }[] = [
    { name: "Train", filters: ["[railway=station]"] },
    { name: "Train halt", filters: ["[railway=halt]"] },
    { name: "Tram", filters: ["[railway=tram_stop]"] },
    { name: "Metro", filters: ["[railway=station][subway=yes]"] },
    { name: "Bus", filters: ["[highway=bus_stop]"] },
    {
        name: "Ferry",
        filters: [
            "[amenity=ferry_terminal]",
            "[public_transport=platform][platform=ferry]",
        ],
    },
    { name: "Light rail", filters: ["[railway=station][light_rail=yes]"] },
    { name: "Light rail halt", filters: ["[railway=halt][light_rail=yes]"] },
    { name: "Funicular", filters: ["[railway=funicular]"] },
    { name: "Cable car", filters: ["[aerialway=station]"] },
    { name: "Train, not metro", filters: ["[railway=station][subway!=yes]"] },
    { name: "Train stop point", filters: ["[railway=stop]"] },
];

const DISPLAY_STYLES = [
    ["zones", "All zones"],
    ["stations", "Stations"],
    ["no-overlap", "Merged"],
    ["no-display", "Hide"],
] as const;

const PAGE = 50;

function Status({
    status,
    loading,
    failed,
    onCancel,
    onRetry,
}: {
    status: LoadStatus;
    loading: string;
    failed: string;
    onCancel: () => void;
    onRetry: () => void;
}) {
    if (status.state === "idle") return null;
    const busy = status.state === "loading";

    return (
        <div className="flex items-center justify-between gap-2" role="status">
            <span
                className={cn(
                    "min-w-0 break-words text-[13px]",
                    !busy && "text-destructive",
                )}
            >
                {status.state === "loading"
                    ? loading
                    : `${failed} ${status.message}`}
            </span>
            <button
                type="button"
                className={actionClass}
                onClick={busy ? onCancel : onRetry}
            >
                {busy ? "Cancel" : "Retry"}
            </button>
        </div>
    );
}

function TypeChoice() {
    const chosen = useStore(displayHidingZonesOptions);
    const custom = useStore(useCustomStations);
    const withDefault = useStore(includeDefaultStations);
    const disabled = custom && !withDefault;

    const toggle = (name: string, filters: string[], on: boolean) => {
        const others = chosen.filter((x) => !filters.includes(x));
        displayHidingZonesOptions.set(on ? [...others, ...filters] : others);
        // Bus and tram stops come in pairs, one per direction
        if (on && (name === "Bus" || name === "Tram"))
            mergeDuplicates.set(true);
    };

    return (
        <fieldset className="flex flex-col" disabled={disabled}>
            <legend className="mb-1 text-[17px] font-semibold">
                Station types
            </legend>
            <div
                className={cn("grid grid-cols-2 gap-x-3", disabled && "hidden")}
            >
                {STATION_TYPES.map(({ name, filters }) => (
                    <label key={name} className={checkClass}>
                        <input
                            type="checkbox"
                            className={boxClass}
                            checked={filters.some((x) => chosen.includes(x))}
                            onChange={(e) =>
                                toggle(name, filters, e.target.checked)
                            }
                        />
                        {name}
                    </label>
                ))}
            </div>
            {disabled && (
                <p className="text-[13px] text-muted-foreground">
                    Only your imported stations are used.
                </p>
            )}
            {!disabled && chosen.length === 0 && (
                <p className="text-[13px] text-destructive">
                    Choose at least one type.
                </p>
            )}
        </fieldset>
    );
}

function CustomList() {
    const custom = useStore(customStations);
    const withDefault = useStore(includeDefaultStations);
    const [url, setUrl] = useState("");

    const importUrl = async () => {
        if (!url) return;
        try {
            const response = await fetch(url);
            const parsed = parseCustomStationsFromText(
                await response.text(),
                response.headers.get("content-type") || undefined,
            );
            if (parsed.length === 0) {
                toast.error("No stations found at that link");
                return;
            }
            customStations.set(parsed);
            toast.success(`Imported ${parsed.length} stations`);
        } catch (e: any) {
            toast.error(`Could not import from the link: ${e.message || e}`);
        }
    };

    const importFiles = async (files: FileList | null) => {
        if (!files?.length) return;
        try {
            const byKey = new Map<string, any>();
            for (const file of Array.from(files)) {
                for (const station of parseCustomStationsFromText(
                    await file.text(),
                    file.type,
                )) {
                    const key = station.id?.includes("/")
                        ? `id:${station.id}`
                        : `pt:${station.lat},${station.lng}`;
                    if (!byKey.has(key)) byKey.set(key, station);
                }
            }
            if (byKey.size === 0) {
                toast.error("No stations found in those files");
                return;
            }
            customStations.set(Array.from(byKey.values()));
            toast.success(`Imported ${byKey.size} stations`);
        } catch (e: any) {
            toast.error(`Could not import the files: ${e.message || e}`);
        }
    };

    return (
        <div className="flex flex-col gap-2">
            <p className="text-[13px] text-muted-foreground">
                Import CSV, GeoJSON or KML. A link must point to the raw file.
            </p>
            <form
                className="flex gap-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    importUrl();
                }}
            >
                <input
                    className={inputClass}
                    placeholder="https://..."
                    aria-label="Link to a station file"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                />
                <button type="submit" className={actionClass}>
                    Import
                </button>
            </form>
            <input
                type="file"
                multiple
                aria-label="Station files"
                className="min-h-11 text-[13px]"
                accept=".csv,.json,.geojson,.kml,application/json,application/vnd.google-earth.kml+xml,text/csv,application/vnd.google-apps.kml+xml,application/xml,text/xml"
                onChange={(e) => importFiles(e.target.files)}
            />
            <label className={checkClass}>
                <input
                    type="checkbox"
                    className={boxClass}
                    checked={withDefault}
                    onChange={(e) =>
                        includeDefaultStations.set(e.target.checked)
                    }
                />
                Also use the map&apos;s stations
            </label>
            {custom.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] tabular-nums">
                        {custom.length} custom station
                        {custom.length === 1 ? "" : "s"} imported
                    </span>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => customStations.set([])}
                    >
                        Clear imported
                    </button>
                </div>
            )}
        </div>
    );
}

type Grouping = "line" | "kind" | "none";

const GROUPINGS: [Grouping, string][] = [
    ["line", "By line"],
    ["kind", "By type"],
    ["none", "A to Z"],
];
const stationGrouping = persistentAtom<Grouping>("stationGrouping", "line");

const MODE_NAMES: Record<LineMode, string> = {
    train: "Train",
    tram: "Tram",
    bus: "Bus",
};

interface Group {
    id: string;
    name: string;
    line?: Line;
    stations: StationCircle[];
}

const count = (n: number) => `${n} ${n === 1 ? "station" : "stations"}`;

/** Lines at all stations of the game area, ruled out or not. */
const useLines = () => {
    const { stations } = useStationList();
    const [lines, setLines] = useState<Line[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!stations) return;
        const controller = new AbortController();
        setFailed(false);
        loadLines(stations, controller.signal)
            .then((found) => !controller.signal.aborted && setLines(found))
            .catch(() => !controller.signal.aborted && setFailed(true));
        return () => controller.abort();
    }, [stations, attempt]);

    return { lines, failed, retry: () => setAttempt((n) => n + 1) };
};

const groupStations = (
    stations: StationCircle[],
    grouping: Grouping,
    lines: Line[] | null,
): Group[] => {
    if (grouping === "none" || (grouping === "line" && !lines)) {
        return [{ id: "all", name: "", stations }];
    }
    const groups = new Map<string, Group>();
    const add = (
        id: string,
        name: string,
        station: StationCircle,
        line?: Line,
    ) => {
        const group = groups.get(id) ?? { id, name, line, stations: [] };
        group.stations.push(station);
        groups.set(id, group);
    };
    // Keeps the order of the lines
    if (grouping === "line") {
        for (const line of lines!) {
            groups.set(line.id, {
                id: line.id,
                name: MODE_NAMES[line.mode],
                line,
                stations: [],
            });
        }
    }
    for (const station of stations) {
        if (grouping === "line") {
            const own = linesAt(lines!, station.properties);
            for (const line of own) add(line.id, "", station);
            if (own.length === 0) add("none", "Line not known", station);
        } else {
            const kinds = new Set(allStops([station.properties]).map(kindOf));
            for (const kind of kinds) add(kind, `${kind}s`, station);
        }
    }
    const found = [...groups.values()].filter((x) => x.stations.length > 0);
    return grouping === "kind" ? _.sortBy(found, "stations.length") : found;
};

function LineBadge({ line }: { line: Line }) {
    const [r, g, b] = [1, 3, 5].map((i) =>
        parseInt((line.color ?? "#1b2633").slice(i, i + 2), 16),
    );
    return (
        <span
            className="min-w-10 shrink-0 rounded-sm border border-border px-1.5 py-0.5 text-center text-[13px] font-bold tabular-nums"
            style={{
                backgroundColor: `rgb(${r} ${g} ${b})`,
                color:
                    r * 0.299 + g * 0.587 + b * 0.114 > 140
                        ? "#111111"
                        : "#ffffff",
            }}
        >
            {line.ref}
        </span>
    );
}

function StationRow({
    station,
    lines,
}: {
    station: StationCircle;
    lines: Line[] | null;
}) {
    const disabled = useStore(disabledStations);
    const selected = useStore(selectedStation);
    const id = station.properties.properties.id;
    const isOff = disabled.includes(id);
    const own = lines ? linesAt(lines, station.properties) : [];
    return (
        <li data-station-id={id} className="flex items-center gap-2 py-1">
            <span
                className={cn(
                    "min-w-0 flex-1 break-words text-[15px]",
                    isOff && "text-muted-foreground line-through",
                )}
            >
                {extractStationLabel(station.properties)}
                {own.length > 0 && (
                    <span className="block text-[13px] text-muted-foreground">
                        {own
                            .slice(0, 8)
                            .map((x) => x.ref)
                            .join(", ")}
                        {own.length > 8 && ` and ${own.length - 8} more`}
                    </span>
                )}
            </span>
            <button
                type="button"
                className={actionClass}
                aria-pressed={selected === id}
                onClick={() => selectedStation.set(id)}
            >
                Show
            </button>
            <button
                type="button"
                className={cn(actionClass, "w-24")}
                onClick={() =>
                    disabledStations.set(
                        isOff
                            ? disabled.filter((x) => x !== id)
                            : [...disabled, id],
                    )
                }
            >
                {isOff ? "Enable" : "Disable"}
            </button>
        </li>
    );
}

function StationGroup({
    group,
    lines,
    searching,
}: {
    group: Group;
    lines: Line[] | null;
    searching: boolean;
}) {
    const [opened, setOpened] = useState(false);
    const [shown, setShown] = useState(PAGE);
    const open = opened || searching || !group.name;
    const [order, setOrder] = useState<string[]>([]);
    const { line } = group;

    useEffect(() => {
        if (!opened || !line) return;
        const controller = new AbortController();
        // Without it, for example offline, the list goes from A to Z
        loadStopOrder(line, controller.signal)
            .then((found) => !controller.signal.aborted && setOrder(found))
            .catch(() => {});
        return () => controller.abort();
    }, [opened, line]);

    const rows = useMemo(() => {
        const position = new Map(order.map((id, i) => [id, i]));
        return _.sortBy(group.stations, [
            (x) =>
                Math.min(
                    ...allStops([x.properties]).map(
                        (stop) => position.get(stop.properties.id) ?? Infinity,
                    ),
                ),
            (x) => String(extractStationLabel(x.properties)).toLowerCase(),
        ]);
    }, [group.stations, order]);
    return (
        <div>
            {group.name && (
                <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpened(!opened)}
                    className="flex min-h-12 w-full items-center gap-2 rounded-md text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {group.line && <LineBadge line={group.line} />}
                    <span className="min-w-0 flex-1 font-semibold">
                        {group.name}
                    </span>
                    <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                        {count(rows.length)}
                    </span>
                    <ChevronDown
                        aria-hidden
                        className={cn("size-5 shrink-0", open && "rotate-180")}
                    />
                </button>
            )}
            {open && (
                <ul
                    className={cn(
                        "flex flex-col divide-y divide-border",
                        group.name && "pb-2 pl-3",
                    )}
                >
                    {rows.slice(0, shown).map((station) => (
                        <StationRow
                            key={station.properties.properties.id}
                            station={station}
                            lines={lines}
                        />
                    ))}
                </ul>
            )}
            {open && rows.length > shown && (
                <button
                    type="button"
                    className={cn(actionClass, "w-full")}
                    onClick={() => setShown(shown + PAGE)}
                >
                    Show more ({rows.length - shown} left)
                </button>
            )}
        </div>
    );
}

function StationRows() {
    const stations = useStore(trainStations);
    const disabled = useStore(disabledStations);
    const selected = useStore(selectedStation);
    const [search, setSearch] = useState("");
    const grouping = useStore(stationGrouping);
    const { lines, failed, retry } = useLines();

    const matches = useMemo(() => {
        const wanted = search.trim().toLowerCase();
        return wanted
            ? stations.filter((s) =>
                  String(extractStationLabel(s.properties))
                      .toLowerCase()
                      .includes(wanted),
              )
            : stations;
    }, [stations, search]);
    const groups = useMemo(
        () => groupStations(matches, grouping, lines),
        [matches, grouping, lines],
    );

    const current = stations.find(
        (s) => s.properties.properties.id === selected,
    );
    const coordinates = current?.properties.geometry.coordinates;
    const href =
        current && coordinates
            ? selected.includes("/")
                ? `https://www.openstreetmap.org/${selected}`
                : `https://www.openstreetmap.org/?mlat=${coordinates[1]}&mlon=${coordinates[0]}#map=17/${coordinates[1]}/${coordinates[0]}`
            : undefined;

    return (
        <div className="flex flex-col gap-2">
            <h3 className="text-[17px] font-semibold tabular-nums">
                {count(stations.length)} still possible
            </h3>
            {current && (
                <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 text-[15px]">
                        Showing one zone:{" "}
                        <a
                            href={href}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold underline underline-offset-2"
                        >
                            {extractStationLabel(current.properties)}
                        </a>
                    </p>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => selectedStation.set("")}
                    >
                        Show all
                    </button>
                </div>
            )}
            <div
                className="grid grid-cols-3 gap-1"
                role="group"
                aria-label="Group stations"
            >
                {GROUPINGS.map(([value, name]) => (
                    <button
                        key={value}
                        type="button"
                        aria-pressed={grouping === value}
                        className={cn(
                            actionClass,
                            "px-1 text-[13px]",
                            grouping === value &&
                                "border-primary bg-primary text-primary-foreground hover:bg-primary",
                        )}
                        onClick={() => stationGrouping.set(value)}
                    >
                        {name}
                    </button>
                ))}
            </div>
            <input
                type="search"
                className={inputClass}
                placeholder="Search station by name"
                aria-label="Search station by name"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
            />
            {grouping === "line" && !lines && (
                <div className="flex items-center justify-between gap-2 text-[13px]">
                    <p role="status">
                        {failed
                            ? "Could not load the lines."
                            : "Loading lines…"}
                    </p>
                    {failed && (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={retry}
                        >
                            Retry
                        </button>
                    )}
                </div>
            )}
            <div className="flex flex-col divide-y divide-border">
                {groups.map((group) => (
                    <StationGroup
                        key={`${grouping} ${group.id}`}
                        group={group}
                        lines={lines}
                        searching={!!search.trim()}
                    />
                ))}
            </div>
            {matches.length === 0 && (
                <p className="text-[13px]">
                    No possible station with that name.
                </p>
            )}
            <div className="grid grid-cols-2 gap-2">
                <button
                    type="button"
                    className={actionClass}
                    onClick={() =>
                        disabledStations.set(
                            stations.map((x) => x.properties.properties.id),
                        )
                    }
                >
                    Disable all
                </button>
                <button
                    type="button"
                    className={actionClass}
                    disabled={disabled.length === 0}
                    onClick={() => disabledStations.set([])}
                >
                    Enable all
                </button>
            </div>
        </div>
    );
}

export function StationsPanel() {
    const show = useStore(displayHidingZones);
    const style = useStore(displayHidingZonesStyle);
    const custom = useStore(useCustomStations);
    const merge = useStore(mergeDuplicates);
    const stations = useStore(trainStations);
    const loading = useStore(zoneStatus);
    const checking = useStore(selectionStatus);
    const found = useStore(zoneNotices);
    const checked = useStore(selectionNotices);
    const [setup, setSetup] = useState(!show);

    return (
        <div className="flex flex-col gap-4 p-3 text-foreground">
            <div
                className="grid grid-cols-2 gap-1"
                role="group"
                aria-label="Stations"
            >
                {[false, true].map((value) => (
                    <button
                        key={String(value)}
                        type="button"
                        aria-pressed={setup === value}
                        className={cn(
                            actionClass,
                            setup === value &&
                                "border-primary bg-primary text-primary-foreground hover:bg-primary",
                        )}
                        onClick={() => {
                            setSetup(value);
                            if (!value) displayHidingZones.set(true);
                        }}
                    >
                        {value ? "Setup" : "Still possible"}
                    </button>
                ))}
            </div>
            <Status
                status={loading}
                loading="Finding hiding zones…"
                failed={
                    stations.length > 0
                        ? "Zones may be out of date."
                        : "Could not load zones."
                }
                onCancel={cancelZones}
                onRetry={retryZones}
            />
            <Status
                status={checking}
                loading="Checking the selected zone…"
                failed="Could not check this zone."
                onCancel={cancelSelection}
                onRetry={retrySelection}
            />
            {[...new Set([...found, ...checked])].map((notice) => (
                <p key={notice} className="flex gap-2 text-[13px] break-words">
                    <TriangleAlert
                        className="size-4 shrink-0 text-destructive"
                        aria-hidden
                    />
                    {notice}
                </p>
            ))}

            {setup ? (
                <>
                    <label className={cn(checkClass, "font-semibold")}>
                        <input
                            type="checkbox"
                            className={boxClass}
                            checked={show}
                            onChange={(e) =>
                                displayHidingZones.set(e.target.checked)
                            }
                        />
                        <span>
                            Show hiding zones
                            <span className="block text-[13px] font-normal text-muted-foreground">
                                Can slow down older phones.
                            </span>
                        </span>
                    </label>

                    {show && stations.length > 0 && (
                        <div
                            className="grid grid-cols-4 gap-1"
                            role="group"
                            aria-label="What the map shows"
                        >
                            {DISPLAY_STYLES.map(([value, name]) => (
                                <button
                                    key={value}
                                    type="button"
                                    aria-pressed={style === value}
                                    className={cn(
                                        actionClass,
                                        "px-1 text-[13px]",
                                        style === value &&
                                            "border-primary bg-primary text-primary-foreground hover:bg-primary",
                                    )}
                                    onClick={() => {
                                        selectedStation.set("");
                                        displayHidingZonesStyle.set(value);
                                    }}
                                >
                                    {name}
                                </button>
                            ))}
                        </div>
                    )}

                    <TypeChoice />

                    <div className="flex flex-col">
                        <label className={checkClass}>
                            <input
                                type="checkbox"
                                className={boxClass}
                                checked={merge}
                                onChange={(e) =>
                                    mergeDuplicates.set(e.target.checked)
                                }
                            />
                            Merge duplicated stations
                        </label>
                        <label className={checkClass}>
                            <input
                                type="checkbox"
                                className={boxClass}
                                checked={custom}
                                onChange={(e) =>
                                    useCustomStations.set(e.target.checked)
                                }
                            />
                            Use a custom station list
                        </label>
                        {custom && <CustomList />}
                    </div>
                </>
            ) : (
                <StationRows />
            )}
        </div>
    );
}
