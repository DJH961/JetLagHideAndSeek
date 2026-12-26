import { useStore } from "@nanostores/react";
import { TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "react-toastify";

import {
    customStations,
    disabledStations,
    displayHidingZones,
    displayHidingZonesOptions,
    displayHidingZonesStyle,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mergeDuplicates,
    trainStations,
    useCustomStations,
} from "@/lib/context";
import { cn } from "@/lib/utils";
import { parseCustomStationsFromText } from "@/maps/api";
import { extractStationLabel } from "@/maps/geo-utils";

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
import { Input } from "./ui/input";
import { UnitSelect } from "./UnitSelect";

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

function StationRows() {
    const stations = useStore(trainStations);
    const disabled = useStore(disabledStations);
    const selected = useStore(selectedStation);
    const [search, setSearch] = useState("");
    const [shown, setShown] = useState(PAGE);
    const off = useMemo(() => new Set(disabled), [disabled]);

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
                {stations.length} possible station
                {stations.length === 1 ? "" : "s"}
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
            <input
                type="search"
                className={inputClass}
                placeholder="Search for a hiding zone"
                aria-label="Search for a hiding zone"
                value={search}
                onChange={(e) => {
                    setSearch(e.target.value);
                    setShown(PAGE);
                }}
            />
            <ul className="flex flex-col divide-y divide-border">
                {matches.slice(0, shown).map((station) => {
                    const id = station.properties.properties.id;
                    const isOff = off.has(id);
                    return (
                        <li
                            key={id}
                            data-station-id={id}
                            className="flex items-center gap-2 py-1"
                        >
                            <span
                                className={cn(
                                    "min-w-0 flex-1 break-words text-[15px]",
                                    isOff &&
                                        "text-muted-foreground line-through",
                                )}
                            >
                                {extractStationLabel(station.properties)}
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
                })}
            </ul>
            {matches.length === 0 && (
                <p className="text-[13px]">No hiding zones found.</p>
            )}
            {matches.length > shown && (
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => setShown(shown + PAGE)}
                >
                    Show more ({matches.length - shown} left)
                </button>
            )}
        </div>
    );
}

export function StationsPanel() {
    const show = useStore(displayHidingZones);
    const style = useStore(displayHidingZonesStyle);
    const radius = useStore(hidingRadius);
    const unit = useStore(hidingRadiusUnits);
    const custom = useStore(useCustomStations);
    const merge = useStore(mergeDuplicates);
    const stations = useStore(trainStations);
    const loading = useStore(zoneStatus);
    const checking = useStore(selectionStatus);
    const found = useStore(zoneNotices);
    const checked = useStore(selectionNotices);

    return (
        <div className="flex flex-col gap-4 p-3 text-foreground">
            <label className={cn(checkClass, "font-semibold")}>
                <input
                    type="checkbox"
                    className={boxClass}
                    checked={show}
                    onChange={(e) => displayHidingZones.set(e.target.checked)}
                />
                <span>
                    Show hiding zones
                    <span className="block text-[13px] font-normal text-muted-foreground">
                        Can slow down older phones.
                    </span>
                </span>
            </label>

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
                        onChange={(e) => mergeDuplicates.set(e.target.checked)}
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

            <div className="flex items-center gap-2">
                <label
                    className="shrink-0 text-[15px] font-semibold"
                    htmlFor="hiding-radius"
                >
                    Zone radius
                </label>
                <Input
                    id="hiding-radius"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    className="h-11 w-24 tabular-nums"
                    value={Number.isFinite(radius) ? radius : ""}
                    onChange={(e) =>
                        hidingRadius.set(parseFloat(e.target.value))
                    }
                />
                <UnitSelect
                    unit={unit}
                    onChange={(value) => hidingRadiusUnits.set(value)}
                />
            </div>

            {show && <StationRows />}
        </div>
    );
}
