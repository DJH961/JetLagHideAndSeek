/** Which stations count, for the set-up of the game. */
import { useStore } from "@nanostores/react";
import { ListChecks, ListFilter } from "lucide-react";
import {
    type ComponentProps,
    type ReactNode,
    useEffect,
    useRef,
    useState,
} from "react";
import { toast } from "react-toastify";

import { actionClass, boxClass, inputClass } from "@/components/hider/styles";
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
    displayHidingZonesOptions,
    includeDefaultStations,
    mergeDuplicates,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import { askStationsAndFilter } from "@/lib/game/askedFilter";
import { isLocked } from "@/lib/game/ledger";
import { proposals, proposeStations } from "@/lib/game/proposals";
import type { StationDelta } from "@/lib/game/setupChange";
import { stationSetupRequest } from "@/lib/prepareArea";
import { cn } from "@/lib/utils";
import { parseCustomStationsFromText } from "@/maps/api";

import { StationSetup } from "./StationSetup";
import { TrainPreset } from "./TrainPreset";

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

/** A ready-made area brings its own list: a type switches its stations. */
function ReadyTypes({ pack }: { pack: AreaPack }) {
    const off = useStore(disabledStations);
    return (
        <Checks>
            {readyTypes(pack).map((type) => {
                const { on, all } = typeCount(pack, type, off);
                return (
                    <label key={type} className={checkClass}>
                        <input
                            type="checkbox"
                            className={boxClass}
                            checked={isTypeOn(pack, type, off)}
                            onChange={(e) =>
                                askStationsAndFilter(
                                    switchType(
                                        pack,
                                        type,
                                        e.target.checked,
                                        off,
                                    ),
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
        </Checks>
    );
}

function TypeChoice() {
    const { chosen, custom, withDefault } = useStationSettings();
    const disabled = custom && !withDefault;
    const ready = readyPackOf(useStore(polyGeoJSON));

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
        <fieldset className="flex flex-col" disabled={disabled && !ready}>
            <legend className="sr-only">Station types</legend>
            {!disabled && (
                <Checks>
                    {STATION_TYPES.map(({ name, filters }) => (
                        <label key={name} className={checkClass}>
                            <input
                                type="checkbox"
                                className={boxClass}
                                checked={filters.some((x) =>
                                    chosen.includes(x),
                                )}
                                onChange={(e) =>
                                    toggle(name, filters, e.target.checked)
                                }
                            />
                            {name}
                        </label>
                    ))}
                </Checks>
            )}
            {disabled && ready && <ReadyTypes pack={ready} />}
            {disabled && !ready && (
                <p className="px-4 text-[13px] text-muted-foreground">
                    Only your imported stations are used.
                </p>
            )}
            {!disabled && chosen.length === 0 && (
                <p className="px-4 pt-1 text-[13px] text-destructive">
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
                        title={`${custom.length} custom station${custom.length === 1 ? "" : "s"}`}
                        end={
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => replace([])}
                            >
                                Clear custom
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

export function StationSetupPanel() {
    const { custom } = useStationSettings();
    const merge = useStore(mergeDuplicates);
    const asked = useStore(stationSetupRequest);
    const [types, setTypes] = useState(asked > 0);
    const [single, setSingle] = useState(false);
    const known = useRef(asked);
    useEffect(() => {
        if (asked !== known.current) setTypes(true);
        known.current = asked;
    }, [asked]);
    return (
        <div className="flex flex-col gap-2 py-2">
            <TrainPreset />
            <Fold
                icon={ListFilter}
                title="Station types and sources"
                open={types}
                onToggle={() => setTypes(!types)}
            >
                <TypeChoice />
                <Rows>
                    <SwitchRow
                        title="Merge duplicated stations"
                        checked={merge}
                        onChange={(on) => mergeDuplicates.set(on)}
                    />
                    <SwitchRow
                        title="Use a custom station list"
                        checked={custom}
                        onChange={(on) =>
                            proposeStations({ useCustomStations: on })
                        }
                    />
                </Rows>
                {custom && <CustomList />}
            </Fold>
            <Fold
                icon={ListChecks}
                title="Stations one by one"
                open={single}
                onToggle={() => setSingle(!single)}
            >
                <StationSetup />
            </Fold>
        </div>
    );
}
