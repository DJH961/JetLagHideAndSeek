import { persistentAtom } from "@nanostores/persistent";
import { useStore } from "@nanostores/react";
import _ from "lodash";
import { BookOpen, ChevronDown, Flag, TriangleAlert } from "lucide-react";
import { atom } from "nanostores";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-toastify";

import { AskBar } from "@/components/game/AskBar";
import { useSure } from "@/components/hider/useSure";
import { shownLines } from "@/components/map/lineOverlay";
import { panelSize } from "@/lib/appearance";
import {
    customStations,
    disabledStations,
    displayHidingZones,
    displayHidingZonesOptions,
    displayHidingZonesStyle,
    disregardedStations,
    includeDefaultStations,
    mergeDuplicates,
    polyGeoJSON,
    trainStations,
    useCustomStations,
} from "@/lib/context";
import { askStationsAndFilter } from "@/lib/game/askedFilter";
import { isLocked } from "@/lib/game/ledger";
import { proposals, proposeStations } from "@/lib/game/proposals";
import { stopForRest } from "@/lib/game/resting";
import type { StationDelta } from "@/lib/game/setupChange";
import { hider } from "@/lib/hider";
import { stationSetupRequest } from "@/lib/prepareArea";
import { startSearch, stationSearch } from "@/lib/searchStation";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import {
    parseCustomStationsFromText,
    type StationCircle,
    type StationPlace,
} from "@/maps/api";
import { allStops, extractStationLabel } from "@/maps/geo-utils";
import {
    isLakeConstance,
    isTypeOn,
    LAKE_TYPES,
    switchType,
    typeCount,
} from "@/maps/lakeConstance";
import { type Line, type LineMode, linesAt, loadStopOrder } from "@/maps/lines";
import { type Badge, focusedLine, matchesSearch } from "@/maps/stopLines";

import { GoogleMapsLink } from "./GoogleMapsLink";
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
import {
    actionClass,
    boxClass,
    checkClass,
    inputClass,
    primaryClass,
} from "./hider/styles";
import { useLines } from "./hider/useLines";
import { kindsOf } from "./hider/useStationList";
import { LineBadge } from "./LineBadge";
import { openRulebook } from "./rulebook/Rulebook";
import { LineView } from "./stations/LineView";
import { RuledOutStations } from "./stations/RuledOutStations";
import { SearchView } from "./stations/SearchView";
import { ShowMyZone } from "./stations/ShowMyZone";
import { StationSetup } from "./stations/StationSetup";
import { LineBadges, useStopLines } from "./stations/StopLines";
import { TrainPreset } from "./stations/TrainPreset";

/** In a room it starts for all seekers, so the first tap only asks. */
const StartHere = ({ id, name }: { id: string; name?: string }) => {
    const { sure, tap } = useSure(
        !!useStore(room),
        () => stopForRest() || startSearch(id),
    );
    return (
        <button
            type="button"
            aria-label={
                name && !sure ? `Start endgame here: ${name}` : undefined
            }
            className={
                name ? cn(actionClass, "gap-1 px-2 text-[13px]") : primaryClass
            }
            onClick={tap}
        >
            <Flag aria-hidden className="size-4" />
            {sure
                ? "Yes, for all"
                : name
                  ? "Endgame"
                  : "Start endgame here"}
        </button>
    );
};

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

/** Station settings as they would be, with what was not asked for yet. */
function useStationSettings() {
    const delta = (useStore(proposals).stationSettings?.change.records
        ?.stationSettings ?? {}) as StationDelta;
    const options = useStore(displayHidingZonesOptions);
    const custom = useStore(useCustomStations);
    const withDefault = useStore(includeDefaultStations);
    const own = useStore(customStations);
    return {
        chosen: delta.zoneOptions ?? options,
        custom: delta.useCustomStations ?? custom,
        withDefault: delta.includeDefaultStations ?? withDefault,
        stations: [
            ...own.filter((s) => !delta.remove?.includes(String(s.id))),
            ...(delta.add ?? []),
        ],
    };
}

/** Lake Constance brings its own list: a type switches its stations there. */
function LakeTypes() {
    const off = useStore(disabledStations);
    return (
        <div className="grid grid-cols-2 gap-x-3">
            {LAKE_TYPES.map((type) => {
                const { on, all } = typeCount(type, off);
                return (
                    <label key={type} className={checkClass}>
                        <input
                            type="checkbox"
                            className={boxClass}
                            checked={isTypeOn(type, off)}
                            onChange={(e) =>
                                askStationsAndFilter(
                                    switchType(type, e.target.checked, off),
                                    `${e.target.checked ? "Use" : "Leave out"} type ${type}`,
                                    { kind: "hand" },
                                )
                            }
                        />
                        <span>
                            {type}
                            <span className="block text-[13px] text-muted-foreground tabular-nums">
                                {on} of {all}
                            </span>
                        </span>
                    </label>
                );
            })}
        </div>
    );
}

function TypeChoice() {
    const { chosen, custom, withDefault } = useStationSettings();
    const disabled = custom && !withDefault;
    const lake = isLakeConstance(useStore(polyGeoJSON));

    const toggle = (name: string, filters: string[], on: boolean) => {
        const others = chosen.filter((x) => !filters.includes(x));
        proposeStations({
            zoneOptions: on ? [...others, ...filters] : others,
        });
        // Bus and tram stops come in pairs, one per direction
        if (on && (name === "Bus" || name === "Tram"))
            mergeDuplicates.set(true);
    };

    return (
        <fieldset className="flex flex-col" disabled={disabled && !lake}>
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
            {disabled && lake && <LakeTypes />}
            {disabled && !lake && (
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
    const { stations: custom, withDefault } = useStationSettings();
    const [url, setUrl] = useState("");

    /** The imported list takes the place of the one before. */
    const replace = (list: typeof custom) => {
        const kept = new Set(list.map((s) => String(s.id)));
        proposeStations({
            add: list,
            remove: custom
                .map((s) => String(s.id))
                .filter((id) => !kept.has(id)),
        });
    };
    const imported = (count: number) =>
        isLocked.get()
            ? toast.info(`${count} stations read. Now ask the other side.`)
            : toast.success(`Imported ${count} stations`);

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
            replace(parsed);
            imported(parsed.length);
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
            replace(Array.from(byKey.values()));
            imported(byKey.size);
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
                        proposeStations({
                            includeDefaultStations: e.target.checked,
                        })
                    }
                />
                Also use the map&apos;s stations
            </label>
            {custom.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] tabular-nums">
                        {custom.length} custom station
                        {custom.length === 1 ? "" : "s"}
                    </span>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => replace([])}
                    >
                        Clear custom
                    </button>
                </div>
            )}
        </div>
    );
}

type Grouping = "line" | "kind" | "none";

const GROUPINGS: [Grouping, string][] = [
    ["line", "Line"],
    ["kind", "Type"],
    ["none", "A to Z"],
];
const stationGrouping = persistentAtom<Grouping>("stationGrouping", "line");

/**
 * Whether the groups are closed, and which were tapped to differ from that.
 * Kept outside the list, so it survives updates and switching tabs.
 */
const foldedGroups = atom({ all: false, except: [] as string[] });

const quietClass =
    "min-h-10 min-w-10 shrink-0 whitespace-nowrap rounded-md px-1.5 text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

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
            const kinds = new Set(
                allStops([station.properties]).flatMap(kindsOf),
            );
            for (const kind of kinds) add(kind, `${kind}s`, station);
        }
    }
    const found = [...groups.values()].filter((x) => x.stations.length > 0);
    return grouping === "kind" ? _.sortBy(found, "stations.length") : found;
};

/** Hiders in a room have no say in what the seekers disregard. */
const useDisregard = () => {
    const hiding = useStore(hider).enabled;
    const inRoom = !!useStore(room);
    return !(hiding && inRoom);
};

function StationRow({
    station,
    badgesOf,
    within,
}: {
    station: StationCircle;
    badgesOf: (station: StationPlace) => Badge[];
    /** The line whose list this is; the others are shown. */
    within?: Line;
}) {
    const disregarded = useStore(disregardedStations);
    const controls = useDisregard();
    const selected = useStore(selectedStation);
    const hiding = useStore(hider).enabled;
    const id = station.properties.properties.id;
    const isOff = controls && disregarded.includes(id);
    const own = badgesOf(station.properties).filter((x) => x.id !== within?.id);
    const name = String(extractStationLabel(station.properties));
    return (
        <li data-station-id={id} className="flex flex-wrap items-center">
            <button
                type="button"
                aria-pressed={selected === id}
                onClick={() => {
                    // Half height leaves the map in sight
                    panelSize.set("half");
                    selectedStation.set(selected === id ? "" : id);
                }}
                className={cn(
                    "min-h-11 min-w-0 flex-1 basis-32 break-words rounded-md px-1 py-1.5 text-left text-[17px] font-semibold leading-tight hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isOff && "text-muted-foreground",
                    selected === id && "underline underline-offset-4",
                )}
            >
                {name}
                {isOff && (
                    <span className="block text-xs font-normal">
                        Disregarded
                    </span>
                )}
                <LineBadges
                    badges={own}
                    all={selected === id}
                    className="pt-0.5"
                />
            </button>
            <span className="ml-auto flex shrink-0 items-center gap-1">
                {!hiding && !isOff && <StartHere id={id} name={name} />}
                {controls && (
                    <button
                        type="button"
                        aria-label={`${isOff ? "Bring back" : "Disregard"} ${name}`}
                        className="min-h-11 shrink-0 rounded-md px-2 text-[13px] text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() =>
                            disregardedStations.set(
                                isOff
                                    ? disregarded.filter((x) => x !== id)
                                    : [...disregarded, id],
                            )
                        }
                    >
                        {isOff ? "Bring back" : "Disregard"}
                    </button>
                )}
            </span>
        </li>
    );
}

/**
 * True once an element has come near the visible part of the page. Forgotten
 * while inactive, so that opening all groups only draws the ones in view.
 */
const useSeen = (active: boolean) => {
    const ref = useRef<HTMLDivElement>(null);
    const [seen, setSeen] = useState(false);
    useEffect(() => {
        if (!active) return setSeen(false);
        if (seen || !ref.current) return;
        const observer = new IntersectionObserver(
            ([entry]) => entry.isIntersecting && setSeen(true),
            { rootMargin: "600px" },
        );
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, [seen, active]);
    return [ref, seen] as const;
};

function StationGroup({
    group,
    badgesOf,
    open,
    onToggle,
}: {
    group: Group;
    badgesOf: (station: StationPlace) => Badge[];
    open: boolean;
    onToggle: () => void;
}) {
    // Hundreds of lines with all their names would slow a phone down
    const [ref, seen] = useSeen(open);
    const [shown, setShown] = useState(PAGE);
    const [order, setOrder] = useState<string[]>([]);
    const { line } = group;

    useEffect(() => {
        if (!seen || !line) return;
        const controller = new AbortController();
        // Without it, for example offline, the list goes from A to Z
        loadStopOrder(line, controller.signal)
            .then((found) => !controller.signal.aborted && setOrder(found))
            .catch(() => {});
        return () => controller.abort();
    }, [seen, line]);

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
        <div ref={ref} className="pb-2">
            {group.name && (
                <button
                    type="button"
                    aria-expanded={open}
                    onClick={onToggle}
                    className="flex min-h-10 w-full items-center gap-1.5 rounded-md px-1 text-left text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {group.line && <LineBadge line={group.line} />}
                    <span className="min-w-0 flex-1 tabular-nums">
                        {group.name}, {count(rows.length)}
                    </span>
                    <ChevronDown
                        aria-hidden
                        className={cn("size-4 shrink-0", open && "rotate-180")}
                    />
                </button>
            )}
            {open && !seen && (
                <div style={{ height: 44 * Math.min(rows.length, PAGE) }} />
            )}
            {open && seen && (
                <ul className="flex flex-col">
                    {rows.slice(0, shown).map((station) => (
                        <StationRow
                            key={station.properties.properties.id}
                            station={station}
                            badgesOf={badgesOf}
                            within={line}
                        />
                    ))}
                </ul>
            )}
            {open && seen && rows.length > shown && (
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

/** Out by the seekers' own word: out of the way, one tap from coming back. */
function Disregarded({
    stations,
    badgesOf,
}: {
    stations: StationCircle[];
    badgesOf: (station: StationPlace) => Badge[];
}) {
    const [open, setOpen] = useState(false);
    if (stations.length === 0) return null;
    const sorted = _.sortBy(stations, (x) =>
        String(extractStationLabel(x.properties)).toLowerCase(),
    );
    return (
        <section className="border-t border-border pt-1">
            <div className="flex items-center gap-2">
                <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpen(!open)}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 text-left text-[15px] text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <span className="tabular-nums">
                        Disregarded ({stations.length})
                    </span>
                    <ChevronDown
                        aria-hidden
                        className={cn("size-4 shrink-0", open && "rotate-180")}
                    />
                </button>
                {open && (
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0 px-2 text-[13px]")}
                        onClick={() => {
                            const back = new Set(
                                stations.map((x) => x.properties.properties.id),
                            );
                            disregardedStations.set(
                                disregardedStations
                                    .get()
                                    .filter((id) => !back.has(id)),
                            );
                        }}
                    >
                        Bring all back
                    </button>
                )}
            </div>
            {open && (
                <ul className="flex flex-col">
                    {sorted.map((station) => (
                        <StationRow
                            key={station.properties.properties.id}
                            station={station}
                            badgesOf={badgesOf}
                        />
                    ))}
                </ul>
            )}
        </section>
    );
}

function StationRows() {
    const stations = useStore(trainStations);
    const disregarded = useStore(disregardedStations);
    const controls = useDisregard();
    const hiding = useStore(hider).enabled;
    const selected = useStore(selectedStation);
    const [search, setSearch] = useState("");
    // No lines are known there, so their place goes to the types
    const lake = isLakeConstance(useStore(polyGeoJSON));
    const groupings = GROUPINGS.filter(([x]) => !(lake && x === "line"));
    const stored = useStore(stationGrouping);
    const chosenGrouping = lake && stored === "line" ? "kind" : stored;
    // A station searched by name is wanted once, not under each of its lines
    const focus = useStore(focusedLine);
    const grouping = focus || search.trim() ? "none" : chosenGrouping;
    const { lines, failed, retry } = useLines();
    const places = useMemo(() => stations.map((s) => s.properties), [stations]);
    const badgesOf = useStopLines(places, lines);

    // The line's own way on the map for as long as its stops are looked at
    useEffect(() => {
        if (!focus || shownLines.get().includes(focus.id)) return;
        shownLines.set([...shownLines.get(), focus.id]);
        return () =>
            shownLines.set(shownLines.get().filter((x) => x !== focus.id));
    }, [focus?.id]);

    const isMatch = useCallback(
        (place: StationPlace) =>
            (!focus || badgesOf(place).some((x) => x.id === focus.id)) &&
            (!search.trim() ||
                matchesSearch(
                    String(extractStationLabel(place)),
                    badgesOf(place),
                    search,
                )),
        [search, focus, badgesOf],
    );
    const matches = useMemo(
        () => stations.filter((s) => isMatch(s.properties)),
        [stations, isMatch],
    );
    const [out, left] = useMemo(() => {
        const ids = new Set(controls ? disregarded : []);
        return _.partition(matches, (s) => ids.has(s.properties.properties.id));
    }, [matches, disregarded, controls]);
    const groups = useMemo(
        () =>
            focus
                ? [
                      {
                          id: "focus",
                          name: "",
                          line: lines?.find((x) => x.id === focus.id),
                          stations: left,
                      },
                  ]
                : groupStations(left, grouping, lines),
        [left, grouping, lines, focus],
    );
    const folded = useStore(foldedGroups);
    const groupKey = (group: Group) => `${grouping} ${group.id}`;
    // A list without headings cannot be closed
    const isOpen = (group: Group) =>
        !group.name || folded.all === folded.except.includes(groupKey(group));
    const foldable = groups.some((group) => group.name);
    const anyOpen = groups.some(isOpen);
    const toggleGroup = (key: string) =>
        foldedGroups.set({
            all: folded.all,
            except: _.xor(folded.except, [key]),
        });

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

    // Nothing to count or to search yet
    const working = useStore(zoneStatus).state === "loading";
    const loading =
        stations.length === 0 &&
        (working || (grouping === "line" && !lines && !failed));
    const gone = controls
        ? stations.filter((s) =>
              disregarded.includes(s.properties.properties.id),
          ).length
        : 0;

    return (
        <div className="flex flex-col gap-2">
            <h3 className="min-w-0 text-[17px] font-semibold tabular-nums">
                {loading
                    ? "Still possible"
                    : `${count(stations.length - gone)} still possible`}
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
                    {coordinates && (
                        <span className="ml-auto flex shrink-0">
                            <GoogleMapsLink
                                at={{
                                    lat: coordinates[1],
                                    lng: coordinates[0],
                                }}
                                name={String(
                                    extractStationLabel(current.properties),
                                )}
                            />
                            <GoogleMapsLink
                                route
                                at={{
                                    lat: coordinates[1],
                                    lng: coordinates[0],
                                }}
                                name={String(
                                    extractStationLabel(current.properties),
                                )}
                            />
                        </span>
                    )}
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => selectedStation.set("")}
                    >
                        Show all
                    </button>
                </div>
            )}
            {current && !hiding && <StartHere id={selected} />}
            <div className="flex items-center gap-1 text-xs">
                <div
                    className="flex items-center"
                    role="group"
                    aria-label="Group stations"
                >
                    <span aria-hidden className="mr-1 text-muted-foreground">
                        Group by
                    </span>
                    {groupings.map(([value, name]) => (
                        <button
                            key={value}
                            type="button"
                            aria-pressed={chosenGrouping === value}
                            className={cn(
                                quietClass,
                                chosenGrouping === value &&
                                    "font-semibold text-foreground underline decoration-2 underline-offset-4",
                            )}
                            onClick={() => stationGrouping.set(value)}
                        >
                            {name}
                        </button>
                    ))}
                </div>
                {foldable && (
                    <button
                        type="button"
                        className={cn(quietClass, "ml-auto")}
                        onClick={() =>
                            foldedGroups.set({ all: anyOpen, except: [] })
                        }
                    >
                        {anyOpen ? "Collapse all" : "Expand all"}
                    </button>
                )}
            </div>
            <input
                type="search"
                className={inputClass}
                placeholder="Name, line or tram"
                aria-label="Search station by name or line"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
            />
            {focus && (
                <div className="flex items-center gap-2">
                    <LineBadge line={focus} />
                    <p className="min-w-0 flex-1 text-[15px] tabular-nums">
                        {count(left.length)}
                    </p>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => focusedLine.set(null)}
                    >
                        Back
                    </button>
                </div>
            )}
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
                        key={groupKey(group)}
                        group={group}
                        badgesOf={badgesOf}
                        open={isOpen(group)}
                        onToggle={() => toggleGroup(groupKey(group))}
                    />
                ))}
            </div>
            {left.length === 0 && !loading && (
                <p className="text-[13px]">
                    {search.trim() || focus
                        ? "No possible station with that name."
                        : "No station is left. Check the answers, or bring one back."}
                </p>
            )}
            <RuledOutStations badgesOf={badgesOf} matches={isMatch} />
            <Disregarded stations={out} badgesOf={badgesOf} />
        </div>
    );
}

type Tab = "endgame" | "possible" | "lines" | "setup";

const TABS: [Tab, string][] = [
    ["possible", "Still possible"],
    ["lines", "Lines"],
    ["setup", "Setup"],
];

let answeredSetupRequest = 0;

export function StationsPanel() {
    const show = useStore(displayHidingZones);
    const style = useStore(displayHidingZonesStyle);
    const { custom } = useStationSettings();
    const merge = useStore(mergeDuplicates);
    const stations = useStore(trainStations);
    const loading = useStore(zoneStatus);
    const checking = useStore(selectionStatus);
    const found = useStore(zoneNotices);
    const checked = useStore(selectionNotices);
    const search = useStore(stationSearch);
    /** The station seekers play the endgame at. */
    const endgameAt = search && !search.hider ? search.stationId : null;
    const [chosen, setTab] = useState<Tab>(show ? "possible" : "setup");
    const tab = chosen === "endgame" && !endgameAt ? "possible" : chosen;
    const asked = useStore(stationSetupRequest);
    const locked = useStore(isLocked);

    // Also when it was asked for before this panel was first shown
    useEffect(() => {
        if (asked === answeredSetupRequest) return;
        answeredSetupRequest = asked;
        setTab("setup");
    }, [asked]);

    const focus = useStore(focusedLine);
    useEffect(() => {
        if (focus) setTab("possible");
    }, [focus]);

    // Whoever enters a room comes to play, not to set up
    const roomId = useStore(room)?.id;
    useEffect(() => {
        if (roomId) setTab("possible");
    }, [roomId]);
    useEffect(() => {
        if (endgameAt) setTab("endgame");
    }, [endgameAt]);

    // Their own zone takes the whole panel of hiders
    if (search?.hider) {
        return (
            <div className="p-3 text-foreground">
                <ShowMyZone />
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-4 p-3 text-foreground">
            <ShowMyZone />
            <div
                className={cn(
                    "grid gap-1",
                    endgameAt
                        ? "grid-cols-[1fr_1fr_1fr_1fr_auto]"
                        : "grid-cols-[1fr_1fr_1fr_auto]",
                )}
                role="group"
                aria-label="Stations"
            >
                {(endgameAt
                    ? [["endgame", "Endgame"] as [Tab, string], ...TABS]
                    : TABS
                ).map(([value, name]) => (
                    <button
                        key={value}
                        type="button"
                        aria-pressed={tab === value}
                        className={cn(
                            actionClass,
                            "px-1 text-[13px]",
                            tab === value &&
                                "border-primary bg-primary text-primary-foreground hover:bg-primary",
                        )}
                        onClick={() => {
                            focusedLine.set(null);
                            setTab(value);
                            if (value === "possible") {
                                displayHidingZones.set(true);
                            }
                        }}
                    >
                        {name}
                    </button>
                ))}
                <button
                    type="button"
                    aria-label="Rules"
                    className="flex size-11 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => openRulebook("hiding")}
                >
                    <BookOpen aria-hidden className="size-5" />
                </button>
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

            {tab === "endgame" ? (
                <SearchView />
            ) : tab === "lines" ? (
                <LineView />
            ) : tab === "setup" ? (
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

                    <TrainPreset />

                    <details open={asked > 0}>
                        <summary className="min-h-11 cursor-pointer py-2.5 text-[15px] font-semibold">
                            Station types and sources
                        </summary>
                        <div className="flex min-w-0 flex-col gap-2">
                            {locked && (
                                <p className="text-[13px] text-muted-foreground">
                                    A game is running: the other side has to
                                    agree.
                                </p>
                            )}
                            <TypeChoice />
                            <div className="flex flex-col">
                                <label className={checkClass}>
                                    <input
                                        type="checkbox"
                                        className={boxClass}
                                        checked={merge}
                                        onChange={(e) =>
                                            mergeDuplicates.set(
                                                e.target.checked,
                                            )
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
                                            proposeStations({
                                                useCustomStations:
                                                    e.target.checked,
                                            })
                                        }
                                    />
                                    Use a custom station list
                                </label>
                                {custom && <CustomList />}
                            </div>
                        </div>
                    </details>

                    <StationSetup />
                    <AskBar className="sticky bottom-0 z-10" />
                </>
            ) : (
                <StationRows />
            )}
        </div>
    );
}
