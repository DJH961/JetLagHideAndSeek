/** Which stations count, for the set-up of the game. */
import { useStore } from "@nanostores/react";
import {
    Check,
    ListChecks,
    MapPin,
    SlidersHorizontal,
    TriangleAlert,
} from "lucide-react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { toast } from "react-toastify";

import {
    actionClass,
    boxClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { useAllStations } from "@/components/hider/useStationList";
import { Row, Rows, SwitchRow } from "@/components/tabs/parts";
import {
    type AreaPack,
    isTypeOn,
    readyPackOf,
    readyTypes,
    switchType,
    typeCount,
} from "@/lib/areas";
import {
    customStations,
    disabledStations,
    displayHidingZones,
    displayHidingZonesOptions,
    displayHidingZonesStyle,
    includeDefaultStations,
    mergeDuplicates,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import { askStationsAndFilter } from "@/lib/game/askedFilter";
import { isLocked } from "@/lib/game/ledger";
import { proposals, proposeStations } from "@/lib/game/proposals";
import type { StationDelta } from "@/lib/game/setupChange";
import { setupOnMap } from "@/lib/game/setupPage";
import { markStationsChosen } from "@/lib/prepareArea";
import { cn } from "@/lib/utils";
import { parseCustomStationsFromText, type StationPlace } from "@/maps/api";
import { allStops } from "@/maps/geo-utils";
import {
    isKind as hasKind,
    kindsOn,
    lacksHalts,
    STATION_KINDS,
    type StationKind,
    STOP_POINTS,
    switchKind,
    withHalts,
} from "@/maps/stationKinds";

import { AddStation, StationSetup } from "./StationSetup";
import { TrainPreset } from "./TrainPreset";

const isKind = (station: StationPlace, kind: StationKind) =>
    allStops([station]).some((x) =>
        hasKind(x.properties as Record<string, any>, kind),
    );

const KIND_NAMES: Record<StationKind, string> = {
    train: "Train",
    metro: "Metro",
    lightRail: "Light rail",
    tram: "Tram",
    bus: "Bus",
    ferry: "Ferry",
    funicular: "Funicular",
    cableCar: "Cable car",
};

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

/** Many small choices: two columns of ticks, ruled as the rows are. */
const Checks = ({ children }: { children: ReactNode }) => (
    <div className="grid grid-cols-2 border-y bg-card px-4 py-1">
        {children}
    </div>
);

const checkClass =
    "flex min-h-11 min-w-0 cursor-pointer items-center gap-3 text-[15px] leading-tight max-[359px]:gap-2";

const Kind = ({
    name,
    count,
    checked,
    onChange,
}: {
    name: string;
    count?: string;
    checked: boolean;
    onChange: (on: boolean) => void;
}) => (
    <label className={checkClass}>
        <input
            type="checkbox"
            className={boxClass}
            checked={checked}
            onChange={(e) => onChange(e.target.checked)}
        />
        <span className="min-w-0">
            {name}
            {count && (
                <span className="block text-[13px] text-muted-foreground tabular-nums">
                    {count}
                </span>
            )}
        </span>
    </label>
);

/** A ready-made area brings its own list: a kind switches its stations. */
function ReadyKinds({ pack }: { pack: AreaPack }) {
    const off = useStore(disabledStations);
    return (
        <Checks>
            {readyTypes(pack).map((type) => {
                const { on, all } = typeCount(pack, type, off);
                return (
                    <Kind
                        key={type}
                        name={type === "Train halt" ? "Small train stop" : type}
                        count={`${on} of ${all}`}
                        checked={isTypeOn(pack, type, off)}
                        onChange={(next) =>
                            askStationsAndFilter(
                                switchType(pack, type, next, off),
                                `${next ? "Use" : "Leave out"} type ${type}`,
                                { kind: "hand" },
                            )
                        }
                    />
                );
            })}
        </Checks>
    );
}

function MapKinds({ stations }: { stations: StationPlace[] | null }) {
    const { chosen } = useStationSettings();
    const asked = !!useStore(proposals).stationSettings;
    const on = kindsOn(chosen);
    const toggle = (kind: StationKind, next: boolean) => {
        proposeStations({ zoneOptions: switchKind(chosen, kind, next) });
        // Bus and tram stops come in pairs, one per direction
        if (next && (kind === "bus" || kind === "tram"))
            mergeDuplicates.set(true);
    };
    const counted = (kind: StationKind) => {
        // What is asked for is not loaded yet
        if (!on.has(kind) || !stations || asked) return undefined;
        const count = stations.filter((x) => isKind(x, kind)).length;
        return count ? String(count) : "None here";
    };
    return (
        <>
            <Checks>
                {STATION_KINDS.map((kind) => (
                    <Kind
                        key={kind}
                        name={KIND_NAMES[kind]}
                        count={counted(kind)}
                        checked={on.has(kind)}
                        onChange={(next) => toggle(kind, next)}
                    />
                ))}
            </Checks>
            {lacksHalts(chosen) && (
                <Rows>
                    <Row
                        title="Small train stops are left out"
                        hint="The map calls them halts"
                        end={
                            <button
                                type="button"
                                className={`${actionClass} -mr-2`}
                                onClick={() =>
                                    proposeStations({
                                        zoneOptions: withHalts(chosen),
                                    })
                                }
                            >
                                Add them
                            </button>
                        }
                    />
                </Rows>
            )}
        </>
    );
}

/** How many that is, and a look at them. */
function Total({
    stations,
    error,
    reload,
}: Pick<ReturnType<typeof useAllStations>, "stations" | "error" | "reload">) {
    const disabled = useStore(disabledStations);
    const { chosen, custom, withDefault } = useStationSettings();
    const none = !chosen.length && !(custom && !withDefault);
    const off = new Set(disabled);
    const left = stations?.filter((x) => !off.has(x.properties.id)).length;
    const out = (stations?.length ?? 0) - (left ?? 0);
    const Icon = error || none || left === 0 ? TriangleAlert : MapPin;
    return (
        <>
            <Rows>
                <Row
                    icon={Icon}
                    strong
                    title={
                        <span role="status" className="tabular-nums">
                            {none
                                ? "Choose at least one kind"
                                : error
                                  ? "Could not load the stations"
                                  : left === undefined
                                    ? "Loading the stations…"
                                    : left === 0
                                      ? "No station in the game"
                                      : `${left} ${left === 1 ? "station" : "stations"} in the game`}
                        </span>
                    }
                    hint={
                        none
                            ? undefined
                            : error || (out > 0 && `${out} left out by hand`)
                    }
                    end={
                        error && !none ? (
                            <button
                                type="button"
                                className={`${actionClass} -mr-2`}
                                onClick={reload}
                            >
                                Try again
                            </button>
                        ) : undefined
                    }
                />
            </Rows>
            <button
                type="button"
                className={cn(primaryClass, "mx-2")}
                disabled={none}
                onClick={() => {
                    markStationsChosen();
                    displayHidingZones.set(true);
                    if (displayHidingZonesStyle.get() === "no-display") {
                        displayHidingZonesStyle.set("zones");
                    }
                    setupOnMap();
                }}
            >
                <Check aria-hidden className="size-4 shrink-0" />
                Done, show them on the map
            </button>
        </>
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
        <>
            <p className="px-4 text-[13px] text-muted-foreground">
                Import CSV, GeoJSON or KML. A link must point to the raw file.
            </p>
            <form
                className="mx-2 flex gap-1"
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
                className="mx-4 min-h-11 min-w-0 text-[13px] file:mr-3 file:min-h-11 file:rounded-md file:border file:border-solid file:border-input file:bg-background file:px-3 file:text-[15px] file:font-semibold file:text-foreground"
                accept=".csv,.json,.geojson,.kml,application/json,application/vnd.google-earth.kml+xml,text/csv,application/vnd.google-apps.kml+xml,application/xml,text/xml"
                onChange={(e) => importFiles(e.target.files)}
            />
            <Rows>
                <SwitchRow
                    title="Also use the map's stations"
                    checked={withDefault}
                    onChange={(on) =>
                        proposeStations({ includeDefaultStations: on })
                    }
                />
                {custom.length > 0 && (
                    <Row
                        title={`${custom.length} station${custom.length === 1 ? "" : "s"} in your list`}
                        end={
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => replace([])}
                            >
                                Remove them all
                            </button>
                        }
                    />
                )}
            </Rows>
        </>
    );
}

/** Closed, but there: what is typed or loaded in it stays. */
const Fold = ({
    open,
    onToggle,
    children,
    ...row
}: {
    open: boolean;
    onToggle: () => void;
    children: ReactNode;
} & Pick<ComponentProps<typeof Row>, "icon" | "title" | "hint">) => (
    <>
        <Rows>
            <Row
                {...row}
                strong
                arrow={open ? "up" : "down"}
                onClick={onToggle}
            />
        </Rows>
        <div className={cn("flex flex-col gap-2 pb-2", !open && "hidden")}>
            {children}
        </div>
    </>
);

/** What few games need. */
function Details({ pack }: { pack?: AreaPack }) {
    const { chosen, custom } = useStationSettings();
    const merge = useStore(mergeDuplicates);
    const stopPoints = chosen.includes(STOP_POINTS);
    return (
        <>
            <AddStation />
            <Rows>
                <SwitchRow
                    title="Merge stops of one station"
                    hint="Such as both sides of a street"
                    checked={merge}
                    onChange={(on) => mergeDuplicates.set(on)}
                />
                {!(custom && pack) && (
                    <SwitchRow
                        title="Also single stop points on the track"
                        checked={stopPoints}
                        onChange={(on) =>
                            proposeStations({
                                zoneOptions: on
                                    ? [...chosen, STOP_POINTS]
                                    : chosen.filter((x) => x !== STOP_POINTS),
                            })
                        }
                    />
                )}
                <SwitchRow
                    title={
                        pack
                            ? `Use the list made for ${pack.name}`
                            : "Use my own list of stations"
                    }
                    checked={custom}
                    onChange={(on) =>
                        proposeStations({ useCustomStations: on })
                    }
                />
            </Rows>
            {custom && !pack && <CustomList />}
        </>
    );
}

export function StationSetupPanel() {
    const { custom, withDefault } = useStationSettings();
    const found = useAllStations();
    const [single, setSingle] = useState(false);
    const [details, setDetails] = useState(false);
    const pack = readyPackOf(useStore(polyGeoJSON));
    const listOnly = custom && !withDefault;
    return (
        <div className="flex flex-col gap-2 py-2">
            <h3 className="px-4 text-[15px] font-semibold">
                {listOnly && !pack
                    ? "Only your own list counts"
                    : "Which kinds of stations count?"}
            </h3>
            {!pack && <TrainPreset />}
            {!listOnly ? (
                <MapKinds stations={found.stations} />
            ) : (
                pack && <ReadyKinds pack={pack} />
            )}
            <Total {...found} />
            <Fold
                icon={ListChecks}
                title="Leave out single stations"
                open={single}
                onToggle={() => setSingle(!single)}
            >
                <StationSetup {...found} />
            </Fold>
            <Fold
                icon={SlidersHorizontal}
                title="Missing stations and own lists"
                open={details}
                onToggle={() => setDetails(!details)}
            >
                <Details pack={pack} />
            </Fold>
        </div>
    );
}
