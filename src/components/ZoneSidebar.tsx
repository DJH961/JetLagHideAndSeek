import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import type { Feature, FeatureCollection } from "geojson";
import * as L from "leaflet";
import _ from "lodash";
import { SidebarCloseIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import {
    Sidebar,
    SidebarContent,
    SidebarContext,
    SidebarGroup,
    SidebarGroupContent,
    SidebarMenu,
    SidebarMenuItem,
} from "@/components/ui/sidebar-r";
import {
    animateMapMovements,
    autoZoom,
    customStations as customStationsAtom,
    disabledStations,
    displayHidingZones,
    displayHidingZonesOptions,
    displayHidingZonesStyle,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations as includeDefaultStationsAtom,
    leafletMapContext,
    mergeDuplicates as mergeDuplicatesAtom,
    planningModeEnabled,
    questionFinishedMapData,
    questions,
    trainStations,
    useCustomStations as useCustomStationsAtom,
} from "@/lib/context";
import { cn } from "@/lib/utils";
import {
    BLANK_GEOJSON,
    findPlacesSpecificInZone,
    findTentacleLocations,
    nearestToQuestion,
    parseCustomStationsFromText,
    QuestionSpecificLocation,
    type StationCircle,
    trainLineNodeFinder,
} from "@/maps/api";
import {
    arcDistance,
    extractStationLabel,
    extractStationName,
    geoSpatialVoronoi,
    holedMask,
    lngLatToText,
    safeUnion,
} from "@/maps/geo-utils";
import type { Units } from "@/maps/schema";
import {
    convertRadius,
    loadStations,
    searchNearbyLocations,
} from "@/maps/stations";

import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "./ui/command";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { MultiSelect } from "./ui/multi-select";
import { ScrollToTop } from "./ui/scroll-to-top";
import { MENU_ITEM_CLASSNAME } from "./ui/sidebar-l";
import { UnitSelect } from "./UnitSelect";

function _previewText(count: number) {
    return `${count} custom station${count === 1 ? "" : "s"} imported`;
}

type LoadStatus =
    | { state: "idle" }
    | { state: "loading" }
    | { state: "error"; message: string };

const IDLE: LoadStatus = { state: "idle" };
const LOADING: LoadStatus = { state: "loading" };
const CANCELLED: LoadStatus = { state: "error", message: "Cancelled." };

const errorText = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

const questionLabel = (question: any, index: number) =>
    `question ${index + 1} (${question.id}${question.data.type ? `, ${question.data.type}` : ""})`;

function LoadStatusItem({
    status,
    loadingText,
    errorPrefix,
    onCancel,
    onRetry,
}: {
    status: LoadStatus;
    loadingText: string;
    errorPrefix: string;
    onCancel: () => void;
    onRetry: () => void;
}) {
    if (status.state === "idle") return null;

    return (
        <SidebarMenuItem
            className="flex items-center justify-between gap-2 p-2 text-sm"
            role="status"
        >
            <span
                className={cn(
                    "min-w-0 break-words",
                    status.state === "error" && "text-red-500",
                )}
            >
                {status.state === "loading"
                    ? loadingText
                    : `${errorPrefix} ${status.message}`}
            </span>
            <Button
                variant="outline"
                className="shrink-0"
                onClick={status.state === "loading" ? onCancel : onRetry}
            >
                {status.state === "loading" ? "Cancel" : "Retry"}
            </Button>
        </SidebarMenuItem>
    );
}

let buttonJustClicked = false;

export const ZoneSidebar = () => {
    const $displayHidingZones = useStore(displayHidingZones);
    const $questionFinishedMapData = useStore(questionFinishedMapData);
    const $displayHidingZonesOptions = useStore(displayHidingZonesOptions);
    const $displayHidingZonesStyle = useStore(displayHidingZonesStyle);
    const $hidingRadius = useStore(hidingRadius);
    const $hidingRadiusUnits = useStore(hidingRadiusUnits);
    const [zoneStatus, setZoneStatus] = useState<LoadStatus>(IDLE);
    const [zoneNotices, setZoneNotices] = useState<string[]>([]);
    const [zoneAttempt, setZoneAttempt] = useState(0);
    const zoneRequest = useRef<AbortController | null>(null);
    const [selectionStatus, setSelectionStatus] = useState<LoadStatus>(IDLE);
    const [selectionNotices, setSelectionNotices] = useState<string[]>([]);
    const [selectionAttempt, setSelectionAttempt] = useState(0);
    const selectionRequest = useRef<AbortController | null>(null);
    const map = useStore(leafletMapContext);
    const stations = useStore(trainStations);
    const $disabledStations = useStore(disabledStations);
    const useCustomStations = useStore(useCustomStationsAtom);
    const mergeDuplicates = useStore(mergeDuplicatesAtom);
    const includeDefaultStations = useStore(includeDefaultStationsAtom);
    const $customStations = useStore(customStationsAtom);
    const [hidingZoneModeStationID, setHidingZoneModeStationID] =
        useState<string>("");
    const [stationSearch, setStationSearch] = useState<string>("");
    const isStationSearchActive = stationSearch.trim().length > 0;
    const setStations = trainStations.set;
    const sidebarRef = useRef<HTMLDivElement>(null);
    const [importUrl, setImportUrl] = useState("");

    const removeHidingZones = () => {
        if (!map) return;

        map.eachLayer((layer: any) => {
            if (layer.hidingZones) {
                // Hopefully only geoJSON layers
                map.removeLayer(layer);
            }
        });
    };

    const showGeoJSON = (
        geoJSONData: any,
        nonOverlappingStations: boolean = false,
        additionalOptions: L.GeoJSONOptions = {},
    ) => {
        if (!map) return;

        removeHidingZones();

        const geoJsonLayer = L.geoJSON(geoJSONData, {
            style: {
                color: "green",
                fillColor: "green",
                fillOpacity: 0.2,
            },
            onEachFeature: nonOverlappingStations
                ? (feature, layer) => {
                      layer.on("click", async () => {
                          if (!map) return;

                          setHidingZoneModeStationID(
                              feature.properties.properties.id,
                          );
                      });
                  }
                : undefined,
            pointToLayer(geoJsonPoint, latlng) {
                const marker = L.marker(latlng, {
                    icon: L.divIcon({
                        html: `<div class="text-black bg-opacity-0"><svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 448 512" width="1em" height="1em" xmlns="http://www.w3.org/2000/svg"><path d="M96 0C43 0 0 43 0 96L0 352c0 48 35.2 87.7 81.1 94.9l-46 46C28.1 499.9 33.1 512 43 512l39.7 0c8.5 0 16.6-3.4 22.6-9.4L160 448l128 0 54.6 54.6c6 6 14.1 9.4 22.6 9.4l39.7 0c10 0 15-12.1 7.9-19.1l-46-46c46-7.1 81.1-46.9 81.1-94.9l0-256c0-53-43-96-96-96L96 0zM64 96c0-17.7 14.3-32 32-32l256 0c17.7 0 32 14.3 32 32l0 96c0 17.7-14.3 32-32 32L96 224c-17.7 0-32-14.3-32-32l0-96zM224 288a48 48 0 1 1 0 96 48 48 0 1 1 0-96z"></path></svg></div>`,
                        className: "",
                    }),
                });

                marker.bindPopup(
                    `<b>${
                        extractStationName(geoJsonPoint) || "No Name Found"
                    } (${lngLatToText(
                        geoJsonPoint.geometry.coordinates as [number, number],
                    )})</b>`,
                );

                return marker;
            },
            ...additionalOptions,
        });

        // @ts-expect-error This is intentionally added as a check
        geoJsonLayer.hidingZones = true;

        geoJsonLayer.addTo(map);
    };

    useEffect(() => {
        setZoneNotices([]);

        if (!map || !$displayHidingZones || !$questionFinishedMapData) {
            setZoneStatus(IDLE);
            return;
        }

        const controller = new AbortController();
        const { signal } = controller;
        zoneRequest.current = controller;
        setZoneStatus(LOADING);

        computeZones($questionFinishedMapData, signal)
            .then(({ circles, notices }) => {
                if (signal.aborted) return;
                setStations(circles);
                setZoneNotices(notices);
                setZoneStatus(IDLE);
                notices.forEach((notice) =>
                    toast.warning(notice, { toastId: notice }),
                );
            })
            .catch((error) => {
                if (signal.aborted) return;
                console.log("Error in hiding zone initialization:", error);
                setZoneStatus({ state: "error", message: errorText(error) });
            });

        // Changed settings or unmounting make this run outdated
        return () => controller.abort();
    }, [
        map,
        $questionFinishedMapData,
        $displayHidingZones,
        $displayHidingZonesOptions,
        $hidingRadius,
        $hidingRadiusUnits,
        useCustomStations,
        includeDefaultStations,
        $customStations,
        mergeDuplicates,
        zoneAttempt,
    ]);

    useEffect(() => {
        setSelectionStatus(IDLE);
        setSelectionNotices([]);

        if (!map) return;

        if (!$displayHidingZones) {
            removeHidingZones();
            return;
        }

        if (!hidingZoneModeStationID) {
            const activeStations = stations.filter(
                (x) => !$disabledStations.includes(x.properties.properties.id),
            );
            try {
                showGeoJSON(
                    styleStations(activeStations, $displayHidingZonesStyle),
                    $displayHidingZonesStyle === "zones",
                );
            } catch (error) {
                console.log("Error while drawing hiding zones:", error);
                toast.error("Could not draw the hiding zones", {
                    toastId: "hiding-zone-draw-error",
                });
            }
            return;
        }

        const hiderStation = _.find(
            stations,
            (c) => c.properties.properties.id === hidingZoneModeStationID,
        );

        if (hiderStation === undefined) {
            toast.error("Invalid hiding zone selected", {
                toastId: "hiding-zone-selection-error",
            });
            return;
        }

        if (!$questionFinishedMapData) return;

        const controller = new AbortController();
        const { signal } = controller;
        selectionRequest.current = controller;
        setSelectionStatus(LOADING);

        selectionProcess(
            hiderStation,
            map,
            stations,
            showGeoJSON,
            $questionFinishedMapData,
            $hidingRadius,
            $hidingRadiusUnits,
            signal,
        )
            .then((notices) => {
                if (signal.aborted) return;
                setSelectionNotices(notices);
                setSelectionStatus(IDLE);
            })
            .catch((error) => {
                if (signal.aborted) return;
                console.log("Error in hiding zone selection:", error);
                setSelectionStatus({
                    state: "error",
                    message: errorText(error),
                });
            });

        // The last selection wins
        return () => controller.abort();
    }, [
        map,
        $disabledStations,
        $displayHidingZones,
        $displayHidingZonesStyle,
        $hidingRadius,
        $hidingRadiusUnits,
        $questionFinishedMapData,
        hidingZoneModeStationID,
        stations,
        selectionAttempt,
    ]);

    return (
        <Sidebar side="right">
            <div className="flex items-center justify-between">
                <h2 className="ml-4 mt-4 font-poppins text-2xl">Hiding Zone</h2>
                <SidebarCloseIcon
                    className="mr-2 visible md:hidden scale-x-[-1]"
                    onClick={() => {
                        SidebarContext.get().setOpenMobile(false);
                    }}
                />
            </div>
            <SidebarContent ref={sidebarRef}>
                <ScrollToTop element={sidebarRef} minHeight={500} />
                <SidebarGroup>
                    <SidebarGroupContent>
                        <SidebarMenu>
                            <SidebarMenuItem className={MENU_ITEM_CLASSNAME}>
                                <Label className="font-semibold font-poppins">
                                    Display hiding zones?
                                </Label>
                                <Checkbox
                                    defaultChecked={$displayHidingZones}
                                    checked={$displayHidingZones}
                                    onCheckedChange={displayHidingZones.set}
                                />
                            </SidebarMenuItem>
                            <SidebarMenuItem
                                className={cn(
                                    MENU_ITEM_CLASSNAME,
                                    "text-orange-500",
                                )}
                            >
                                Warning: This feature can drastically slow down
                                your device.
                            </SidebarMenuItem>
                            <LoadStatusItem
                                status={zoneStatus}
                                loadingText="Finding hiding zones..."
                                errorPrefix={
                                    stations.length > 0
                                        ? "Zones may be out of date."
                                        : "Could not load zones."
                                }
                                onCancel={() => {
                                    zoneRequest.current?.abort();
                                    setZoneStatus(CANCELLED);
                                }}
                                onRetry={() => setZoneAttempt((n) => n + 1)}
                            />
                            <LoadStatusItem
                                status={selectionStatus}
                                loadingText="Checking selected zone..."
                                errorPrefix="Could not check this zone."
                                onCancel={() => {
                                    selectionRequest.current?.abort();
                                    setSelectionStatus(CANCELLED);
                                }}
                                onRetry={() =>
                                    setSelectionAttempt((n) => n + 1)
                                }
                            />
                            {_.uniq([...zoneNotices, ...selectionNotices]).map(
                                (notice) => (
                                    <SidebarMenuItem
                                        key={notice}
                                        className="p-2 text-sm text-orange-500 break-words"
                                    >
                                        {notice}
                                    </SidebarMenuItem>
                                ),
                            )}
                            <SidebarMenuItem className={MENU_ITEM_CLASSNAME}>
                                <div className="flex flex-row items-center justify-between w-full">
                                    <Label className="font-semibold font-poppins">
                                        Use custom station list?
                                    </Label>
                                    <Checkbox
                                        checked={useCustomStations}
                                        onCheckedChange={(v) =>
                                            useCustomStationsAtom.set(!!v)
                                        }
                                    />
                                </div>
                            </SidebarMenuItem>
                            <SidebarMenuItem className={MENU_ITEM_CLASSNAME}>
                                <div className="flex flex-row items-center justify-between w-full">
                                    <Label className="font-semibold font-poppins">
                                        Merge duplicated stations?
                                    </Label>
                                    <Checkbox
                                        checked={mergeDuplicates}
                                        onCheckedChange={(v) =>
                                            mergeDuplicatesAtom.set(!!v)
                                        }
                                    />
                                </div>
                            </SidebarMenuItem>
                            {useCustomStations && (
                                <>
                                    <SidebarMenuItem
                                        className={MENU_ITEM_CLASSNAME}
                                    >
                                        <div className="flex flex-col gap-2 w-full">
                                            <Label className="font-semibold font-poppins leading-5">
                                                Import stations from URL (CSV,
                                                GeoJSON, KML). This must be a
                                                raw file link.
                                            </Label>
                                            <div className="flex gap-2">
                                                <Input
                                                    placeholder="https://..."
                                                    value={importUrl}
                                                    onChange={(e) =>
                                                        setImportUrl(
                                                            e.target.value,
                                                        )
                                                    }
                                                />
                                                <button
                                                    className="bg-blue-600 text-white px-3 rounded-md"
                                                    onClick={async () => {
                                                        if (!importUrl) return;
                                                        try {
                                                            const res =
                                                                await fetch(
                                                                    importUrl,
                                                                );
                                                            const contentType =
                                                                res.headers.get(
                                                                    "content-type",
                                                                ) || undefined;
                                                            const text =
                                                                await res.text();
                                                            const parsed =
                                                                parseCustomStationsFromText(
                                                                    text,
                                                                    contentType ||
                                                                        undefined,
                                                                );
                                                            if (
                                                                parsed.length ===
                                                                0
                                                            ) {
                                                                toast.error(
                                                                    "No stations found in provided URL",
                                                                );
                                                                return;
                                                            }
                                                            customStationsAtom.set(
                                                                parsed,
                                                            );
                                                            toast.success(
                                                                `Imported ${parsed.length} stations`,
                                                            );
                                                        } catch (e: any) {
                                                            toast.error(
                                                                `Failed to import from URL: ${e.message || e}`,
                                                            );
                                                        }
                                                    }}
                                                >
                                                    Import
                                                </button>
                                            </div>
                                            <div>
                                                <Input
                                                    type="file"
                                                    multiple
                                                    accept=".csv,.json,.geojson,.kml,application/json,application/vnd.google-earth.kml+xml,text/csv,application/vnd.google-apps.kml+xml,application/xml,text/xml"
                                                    onInput={async (e) => {
                                                        const files = (
                                                            e.target as HTMLInputElement
                                                        ).files;
                                                        if (
                                                            !files ||
                                                            files.length === 0
                                                        )
                                                            return;
                                                        try {
                                                            const all: any[] =
                                                                [];
                                                            for (const file of Array.from(
                                                                files,
                                                            )) {
                                                                const text =
                                                                    await file.text();
                                                                const parsed =
                                                                    parseCustomStationsFromText(
                                                                        text,
                                                                        file.type,
                                                                    );
                                                                all.push(
                                                                    ...parsed,
                                                                );
                                                            }
                                                            if (
                                                                all.length === 0
                                                            ) {
                                                                toast.error(
                                                                    "No stations found in uploaded files",
                                                                );
                                                                return;
                                                            }
                                                            const byKey =
                                                                new Map<
                                                                    string,
                                                                    any
                                                                >();
                                                            for (const s of all) {
                                                                const key =
                                                                    s.id &&
                                                                    s.id.includes(
                                                                        "/",
                                                                    )
                                                                        ? `id:${s.id}`
                                                                        : `pt:${s.lat},${s.lng}`;
                                                                if (
                                                                    !byKey.has(
                                                                        key,
                                                                    )
                                                                )
                                                                    byKey.set(
                                                                        key,
                                                                        s,
                                                                    );
                                                            }
                                                            const unique =
                                                                Array.from(
                                                                    byKey.values(),
                                                                );
                                                            customStationsAtom.set(
                                                                unique,
                                                            );
                                                            toast.success(
                                                                `Imported ${unique.length} stations`,
                                                            );
                                                        } catch (e: any) {
                                                            toast.error(
                                                                `Failed to import files: ${e.message || e}`,
                                                            );
                                                        }
                                                    }}
                                                />
                                            </div>
                                            <div className="flex flex-row items-center justify-between w-full">
                                                <Label className="font-semibold font-poppins">
                                                    Include default stations
                                                    with custom list?
                                                </Label>
                                                <Checkbox
                                                    checked={
                                                        includeDefaultStations
                                                    }
                                                    onCheckedChange={(v) =>
                                                        includeDefaultStationsAtom.set(
                                                            !!v,
                                                        )
                                                    }
                                                />
                                            </div>
                                            {$customStations.length > 0 && (
                                                <div className="text-sm text-gray-300">
                                                    {_previewText(
                                                        $customStations.length,
                                                    )}
                                                </div>
                                            )}
                                            {$customStations.length > 0 && (
                                                <div className="flex gap-2">
                                                    <Button
                                                        className="w-full"
                                                        onClick={() =>
                                                            customStationsAtom.set(
                                                                [],
                                                            )
                                                        }
                                                    >
                                                        Clear Imported
                                                    </Button>
                                                </div>
                                            )}
                                        </div>
                                    </SidebarMenuItem>
                                </>
                            )}
                            <SidebarMenuItem className={MENU_ITEM_CLASSNAME}>
                                <MultiSelect
                                    options={[
                                        {
                                            label: "Railway Stations",
                                            value: "[railway=station]",
                                        },
                                        {
                                            label: "Railway Halts",
                                            value: "[railway=halt]",
                                        },
                                        {
                                            label: "Railway Stops",
                                            value: "[railway=stop]",
                                        },
                                        {
                                            label: "Tram Stops",
                                            value: "[railway=tram_stop]",
                                        },
                                        {
                                            label: "Bus Stops",
                                            value: "[highway=bus_stop]",
                                        },
                                        {
                                            label: "Ferry Terminals",
                                            value: "[amenity=ferry_terminal]",
                                        },
                                        {
                                            label: "Ferry Platforms (public transport)",
                                            value: "[public_transport=platform][platform=ferry]",
                                        },
                                        {
                                            label: "Funicular Stations",
                                            value: "[railway=funicular]",
                                        },
                                        {
                                            label: "Aerialway Stations",
                                            value: "[aerialway=station]",
                                        },
                                        {
                                            label: "Railway Stations Excluding Subways",
                                            value: "[railway=station][subway!=yes]",
                                        },
                                        {
                                            label: "Subway Stations",
                                            value: "[railway=station][subway=yes]",
                                        },
                                        {
                                            label: "Light Rail Stations",
                                            value: "[railway=station][light_rail=yes]",
                                        },
                                        {
                                            label: "Light Rail Halts",
                                            value: "[railway=halt][light_rail=yes]",
                                        },
                                    ]}
                                    onValueChange={
                                        displayHidingZonesOptions.set
                                    }
                                    defaultValue={$displayHidingZonesOptions}
                                    placeholder="Select allowed places"
                                    animation={2}
                                    maxCount={3}
                                    modalPopover
                                    className="!bg-popover bg-opacity-100"
                                    disabled={
                                        useCustomStations &&
                                        !includeDefaultStations
                                    }
                                />
                            </SidebarMenuItem>
                            <SidebarMenuItem>
                                <Label className="font-semibold font-poppins ml-2">
                                    Hiding Zone Radius
                                </Label>
                                <div
                                    className={cn(
                                        MENU_ITEM_CLASSNAME,
                                        "gap-2 flex flex-row",
                                    )}
                                >
                                    <Input
                                        type="number"
                                        className="rounded-md p-2 w-16"
                                        value={
                                            Number.isFinite($hidingRadius)
                                                ? $hidingRadius
                                                : ""
                                        }
                                        onChange={(e) => {
                                            hidingRadius.set(
                                                parseFloat(e.target.value),
                                            );
                                        }}
                                    />
                                    <UnitSelect
                                        unit={$hidingRadiusUnits}
                                        onChange={(unit) => {
                                            hidingRadiusUnits.set(unit);
                                        }}
                                    />
                                </div>
                            </SidebarMenuItem>
                            {$displayHidingZones && stations.length > 0 && (
                                <SidebarMenuItem
                                    className="bg-popover hover:bg-accent relative flex cursor-pointer gap-2 select-none items-center rounded-sm px-2 py-2.5 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected='true']:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0"
                                    onClick={() => {
                                        setHidingZoneModeStationID("");
                                        displayHidingZonesStyle.set(
                                            "no-display",
                                        );
                                    }}
                                >
                                    No Display
                                </SidebarMenuItem>
                            )}
                            {$displayHidingZones && stations.length > 0 && (
                                <SidebarMenuItem
                                    className="bg-popover hover:bg-accent relative flex cursor-pointer gap-2 select-none items-center rounded-sm px-2 py-2.5 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected='true']:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0"
                                    onClick={() => {
                                        setHidingZoneModeStationID("");
                                        displayHidingZonesStyle.set("stations");
                                    }}
                                >
                                    All Stations
                                </SidebarMenuItem>
                            )}
                            {$displayHidingZones && stations.length > 0 && (
                                <SidebarMenuItem
                                    className="bg-popover hover:bg-accent relative flex cursor-pointer gap-2 select-none items-center rounded-sm px-2 py-2.5 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected='true']:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0"
                                    onClick={() => {
                                        setHidingZoneModeStationID("");
                                        displayHidingZonesStyle.set("zones");
                                    }}
                                >
                                    All Zones
                                </SidebarMenuItem>
                            )}
                            {$displayHidingZones && stations.length > 0 && (
                                <SidebarMenuItem
                                    className="bg-popover hover:bg-accent relative flex cursor-pointer gap-2 select-none items-center rounded-sm px-2 py-2.5 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected='true']:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0"
                                    onClick={() => {
                                        setHidingZoneModeStationID("");
                                        displayHidingZonesStyle.set(
                                            "no-overlap",
                                        );
                                    }}
                                >
                                    No Overlap
                                </SidebarMenuItem>
                            )}
                            {$displayHidingZones && hidingZoneModeStationID && (
                                <SidebarMenuItem
                                    className={cn(
                                        MENU_ITEM_CLASSNAME,
                                        "bg-popover hover:bg-accent",
                                    )}
                                >
                                    Current:{" "}
                                    {(() => {
                                        const selected = stations.find(
                                            (x) =>
                                                x.properties.properties.id ===
                                                hidingZoneModeStationID,
                                        );
                                        if (!selected) return null;
                                        const displayName = extractStationLabel(
                                            selected?.properties,
                                        );
                                        const id = selected?.properties
                                            .properties.id as string;
                                        const coords = selected?.properties
                                            .geometry.coordinates as [
                                            number,
                                            number,
                                        ];
                                        const href = id?.includes("/")
                                            ? `https://www.openstreetmap.org/${id}`
                                            : `https://www.openstreetmap.org/?mlat=${coords[1]}&mlon=${coords[0]}#map=17/${coords[1]}/${coords[0]}`;
                                        return (
                                            <a
                                                href={href}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="text-blue-500"
                                            >
                                                {displayName}
                                            </a>
                                        );
                                    })()}
                                </SidebarMenuItem>
                            )}
                            {$displayHidingZones &&
                                $disabledStations.length > 0 && (
                                    <SidebarMenuItem
                                        className="bg-popover hover:bg-accent relative flex cursor-pointer gap-2 select-none items-center rounded-sm px-2 py-2.5 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected='true']:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0"
                                        onClick={() => {
                                            disabledStations.set([]);
                                        }}
                                    >
                                        Clear Disabled
                                    </SidebarMenuItem>
                                )}
                            {$displayHidingZones && (
                                <SidebarMenuItem
                                    className="bg-popover hover:bg-accent relative flex cursor-pointer gap-2 select-none items-center rounded-sm px-2 py-2.5 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected='true']:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0"
                                    onClick={() => {
                                        disabledStations.set(
                                            stations.map(
                                                (x) =>
                                                    x.properties.properties.id,
                                            ),
                                        );
                                    }}
                                >
                                    Disable All
                                </SidebarMenuItem>
                            )}
                            {$displayHidingZones && (
                                <Command
                                    key={
                                        isStationSearchActive
                                            ? "station-search-active"
                                            : "station-search-idle"
                                    }
                                    shouldFilter={isStationSearchActive}
                                >
                                    <CommandInput
                                        placeholder="Search for a hiding zone..."
                                        value={stationSearch}
                                        onValueChange={setStationSearch}
                                    />
                                    <CommandList className="max-h-full">
                                        <CommandEmpty>
                                            No hiding zones found.
                                        </CommandEmpty>
                                        <CommandGroup>
                                            {stations.map((station) => (
                                                <CommandItem
                                                    key={
                                                        station.properties
                                                            .properties.id
                                                    }
                                                    data-station-id={
                                                        station.properties
                                                            .properties.id
                                                    }
                                                    className={cn(
                                                        $disabledStations.includes(
                                                            station.properties
                                                                .properties.id,
                                                        ) && "line-through",
                                                    )}
                                                    onSelect={async () => {
                                                        if (!map) return;

                                                        setTimeout(() => {
                                                            if (
                                                                buttonJustClicked
                                                            ) {
                                                                buttonJustClicked =
                                                                    false;
                                                                return;
                                                            }

                                                            if (
                                                                $disabledStations.includes(
                                                                    station
                                                                        .properties
                                                                        .properties
                                                                        .id,
                                                                )
                                                            ) {
                                                                disabledStations.set(
                                                                    [
                                                                        ...$disabledStations.filter(
                                                                            (
                                                                                x,
                                                                            ) =>
                                                                                x !==
                                                                                station
                                                                                    .properties
                                                                                    .properties
                                                                                    .id,
                                                                        ),
                                                                    ],
                                                                );
                                                            } else {
                                                                disabledStations.set(
                                                                    [
                                                                        ...$disabledStations,
                                                                        station
                                                                            .properties
                                                                            .properties
                                                                            .id,
                                                                    ],
                                                                );
                                                            }

                                                            setStations([
                                                                ...stations,
                                                            ]);
                                                        }, 100);
                                                    }}
                                                >
                                                    {extractStationLabel(
                                                        station.properties,
                                                    )}
                                                    <button
                                                        onClick={async () => {
                                                            if (!map) return;

                                                            buttonJustClicked =
                                                                true;

                                                            setHidingZoneModeStationID(
                                                                station
                                                                    .properties
                                                                    .properties
                                                                    .id,
                                                            );
                                                        }}
                                                        className="bg-slate-600 p-0.5 rounded-md"
                                                    >
                                                        View
                                                    </button>
                                                </CommandItem>
                                            ))}
                                        </CommandGroup>
                                    </CommandList>
                                </Command>
                            )}
                        </SidebarMenu>
                    </SidebarGroupContent>
                </SidebarGroup>
            </SidebarContent>
        </Sidebar>
    );
};

function styleStations(
    circles: StationCircle[],
    style: string,
): FeatureCollection | Feature {
    switch (style) {
        case "no-display":
            return { type: "FeatureCollection", features: [] };

        case "no-overlap":
            return safeUnion(turf.featureCollection(circles));

        case "stations":
            return turf.featureCollection(circles.map((c) => c.properties));

        default:
            return turf.featureCollection(circles);
    }
}

const assertRadius = (radius: number) => {
    if (!(radius > 0)) {
        throw new Error("Enter a hiding zone radius above 0.");
    }
};

async function computeZones(mapData: any, signal: AbortSignal) {
    const radius = hidingRadius.get();
    const unit = hidingRadiusUnits.get();
    assertRadius(radius);

    const places = await loadStations(signal);
    const notices: string[] = [];

    const unionized = safeUnion(
        turf.simplify(mapData, {
            tolerance: 0.001,
        }),
    );

    let circles = places
        .map((place) =>
            turf.circle(turf.getCoord(place), radius, {
                steps: 32,
                units: unit,
                properties: place,
            }),
        )
        .filter(
            (circle) => !turf.booleanWithin(circle, unionized),
        ) as StationCircle[];

    for (const [index, question] of questions.get().entries()) {
        if (planningModeEnabled.get() && question.data.drag) {
            continue;
        }
        if (circles.length === 0) break;

        const label = questionLabel(question, index);
        try {
            circles = await filterZones(
                question,
                circles,
                radius,
                unit,
                signal,
                (reason) => notices.push(`Skipped ${label}: ${reason}`),
            );
        } catch (error) {
            signal.throwIfAborted();
            notices.push(
                `Could not apply ${label} to the zones: ${errorText(error)}`,
            );
        }
        signal.throwIfAborted();
    }

    return { circles, notices };
}

async function filterZones(
    question: any,
    circles: StationCircle[],
    radius: number,
    unit: Units,
    signal: AbortSignal,
    skip: (reason: string) => void,
): Promise<StationCircle[]> {
    if (
        question.id === "matching" &&
        (question.data.type === "same-first-letter-station" ||
            question.data.type === "same-length-station" ||
            question.data.type === "same-train-line")
    ) {
        const location = turf.point([question.data.lng, question.data.lat]);

        const nearestTrainStation = turf.nearestPoint(
            location,
            turf.featureCollection(circles.map((x) => x.properties)) as any,
        );

        if (question.data.type === "same-train-line") {
            // Custom-only lists don't have reliable OSM IDs
            if (
                useCustomStationsAtom.get() &&
                !includeDefaultStationsAtom.get()
            ) {
                skip("not supported with custom-only station lists.");
                return circles;
            }

            const nid = nearestTrainStation.properties.id as string | undefined;
            if (!nid || !nid.includes("/")) {
                skip("the nearest station has no OSM id.");
                return circles;
            }

            const nodes = await trainLineNodeFinder(nid, { signal });

            if (nodes.length === 0) {
                skip(
                    `no train line found for ${extractStationName(nearestTrainStation) || "the nearest station"}.`,
                );
                return circles;
            }

            return circles.filter((circle) => {
                const idProp = circle.properties.properties.id;
                if (!idProp || !idProp.includes("/")) return false;
                const id = parseInt(idProp.split("/")[1]);

                return question.data.same
                    ? nodes.includes(id)
                    : !nodes.includes(id);
            });
        }

        const englishName = extractStationName(nearestTrainStation);

        if (!englishName) {
            skip("the nearest station has no English name.");
            return circles;
        }

        if (question.data.type === "same-first-letter-station") {
            const letter = englishName[0].toUpperCase();

            return circles.filter((circle) => {
                const name = extractStationName(circle.properties);
                if (!name) return false;

                return question.data.same
                    ? name[0].toUpperCase() === letter
                    : name[0].toUpperCase() !== letter;
            });
        }

        const seekerLength = englishName.length;
        const comparison = question.data.lengthComparison;

        return circles.filter((circle) => {
            const name = extractStationName(circle.properties);
            if (!name) return false;

            if (comparison === "same") {
                return name.length === seekerLength;
            } else if (comparison === "shorter") {
                return name.length < seekerLength;
            } else if (comparison === "longer") {
                return name.length > seekerLength;
            }
            return false;
        });
    }

    if (
        question.id === "measuring" &&
        (question.data.type === "mcdonalds" || question.data.type === "seven11")
    ) {
        const points = await findPlacesSpecificInZone(
            question.data.type === "mcdonalds"
                ? QuestionSpecificLocation.McDonalds
                : QuestionSpecificLocation.Seven11,
            { signal },
        );
        if (points.features.length === 0) {
            throw new Error("no matching places found in the game area.");
        }

        const seeker = turf.point([question.data.lng, question.data.lat]);
        const distance = await arcDistance(
            seeker,
            turf.nearestPoint(seeker, points as any),
            "miles",
        );
        const margin = convertRadius(radius, unit, "miles");

        const eligible = await Promise.all(
            circles.map(async (circle) => {
                const point = turf.point(turf.getCoord(circle.properties));
                const stationDistance = await arcDistance(
                    point,
                    turf.nearestPoint(point, points as any),
                    "miles",
                );

                return question.data.hiderCloser
                    ? stationDistance < distance + margin
                    : stationDistance > distance - margin;
            }),
        );
        return circles.filter((_, index) => eligible[index]);
    }

    return circles;
}

async function selectionProcess(
    station: any,
    map: L.Map,
    stations: any[],
    showGeoJSON: (geoJSONData: any) => void,
    $questionFinishedMapData: any,
    $hidingRadius: number,
    $hidingRadiusUnits: Units,
    signal: AbortSignal,
): Promise<string[]> {
    assertRadius($hidingRadius);
    const notices: string[] = [];

    const bbox = turf.bbox(station);

    const bounds: [[number, number], [number, number]] = [
        [bbox[1], bbox[0]],
        [bbox[3], bbox[2]],
    ];

    let mapData: any = turf.featureCollection([
        safeUnion(
            turf.featureCollection([
                ...$questionFinishedMapData.features,
                turf.mask(station),
            ]),
        ),
    ]);

    for (const [index, question] of questions.get().entries()) {
        if (planningModeEnabled.get() && question.data.drag) {
            continue;
        }

        const previousMapData = mapData;
        try {
            mapData = await narrowZone(question, mapData);
        } catch (error) {
            signal.throwIfAborted();
            mapData = previousMapData;
            notices.push(
                `Could not apply ${questionLabel(question, index)} to this zone: ${errorText(error)}`,
            );
        }
        signal.throwIfAborted();
    }

    async function narrowZone(question: any, mapData: any): Promise<any> {
        if (
            (question.id === "measuring" || question.id === "matching") &&
            (question.data.type === "aquarium" ||
                question.data.type === "zoo" ||
                question.data.type === "theme_park" ||
                question.data.type === "peak" ||
                question.data.type === "museum" ||
                question.data.type === "hospital" ||
                question.data.type === "cinema" ||
                question.data.type === "library" ||
                question.data.type === "golf_course" ||
                question.data.type === "consulate" ||
                question.data.type === "park")
        ) {
            const nearestQuestion = await nearestToQuestion(question.data, {
                signal,
            });
            signal.throwIfAborted();

            const nearby = await searchNearbyLocations<any>({
                find: async (radius) =>
                    (
                        await findTentacleLocations(
                            {
                                lat: station.properties.geometry.coordinates[1],
                                lng: station.properties.geometry.coordinates[0],
                                radius,
                                unit: "miles",
                                locationType: question.data.type,
                            },
                            "Finding matching locations to hiding zone...",
                            { signal },
                        )
                    ).features,
                distanceTo: (x) =>
                    arcDistance(
                        turf.point(turf.getCoord(x)),
                        station.properties,
                        "miles",
                    ),
                margin:
                    convertRadius($hidingRadius, $hidingRadiusUnits, "miles") *
                    2,
                unit: $hidingRadiusUnits,
                signal,
            });
            // If it doesn't have a name, it's not a valid location
            const nearestPoints = nearby.filter((x) => x.properties.name);

            if (question.id === "matching") {
                const voronoi = geoSpatialVoronoi(
                    turf.featureCollection(nearestPoints),
                );

                const correctPolygon = voronoi.features.find((feature: any) => {
                    return (
                        feature.properties.site.properties.name ===
                        nearestQuestion.properties.name
                    );
                });

                if (!correctPolygon) {
                    if (question.data.same) {
                        mapData = BLANK_GEOJSON;
                    }

                    return mapData;
                }

                if (question.data.same) {
                    mapData = safeUnion(
                        turf.featureCollection([
                            ...mapData.features,
                            turf.mask(correctPolygon),
                        ]),
                    );
                } else {
                    mapData = safeUnion(
                        turf.featureCollection([
                            ...mapData.features,
                            correctPolygon,
                        ]),
                    );
                }
            } else {
                const circles = nearestPoints.map((x) =>
                    turf.circle(
                        turf.getCoord(x),
                        nearestQuestion.properties.distanceToPoint,
                    ),
                );

                if (question.data.hiderCloser) {
                    mapData = safeUnion(
                        turf.featureCollection([
                            ...mapData.features,
                            holedMask(turf.featureCollection(circles)),
                        ]),
                    );
                } else {
                    mapData = safeUnion(
                        turf.featureCollection([
                            ...mapData.features,
                            ...circles,
                        ]),
                    );
                }
            }
        }
        if (
            question.id === "measuring" &&
            question.data.type === "rail-measure"
        ) {
            const location = turf.point([question.data.lng, question.data.lat]);

            const nearestTrainStation = turf.nearestPoint(
                location,
                turf.featureCollection(
                    stations.map((x) => x.properties.geometry),
                ),
            );

            const distance = await arcDistance(location, nearestTrainStation);

            const nearbyStations = await Promise.all(
                stations.map(
                    async (x) =>
                        (await arcDistance(
                            station.properties.geometry,
                            x.properties.geometry,
                        )) <
                        distance +
                            convertRadius(
                                $hidingRadius,
                                $hidingRadiusUnits,
                                "kilometers",
                            ),
                ),
            );
            const circles = stations
                .filter((_, index) => nearbyStations[index])
                .map((x) => turf.circle(x.properties.geometry, distance));

            if (question.data.hiderCloser) {
                mapData = safeUnion(
                    turf.featureCollection([
                        ...mapData.features,
                        holedMask(turf.featureCollection(circles)),
                    ]),
                );
            } else {
                mapData = safeUnion(
                    turf.featureCollection([...mapData.features, ...circles]),
                );
            }
        }
        if (
            question.id === "measuring" &&
            (question.data.type === "mcdonalds" ||
                question.data.type === "seven11")
        ) {
            const points = await findPlacesSpecificInZone(
                question.data.type === "mcdonalds"
                    ? QuestionSpecificLocation.McDonalds
                    : QuestionSpecificLocation.Seven11,
                { signal },
            );
            if (points.features.length === 0) {
                throw new Error("no matching places found in the game area.");
            }

            const seeker = turf.point([question.data.lng, question.data.lat]);
            const nearest = turf.nearestPoint(seeker, points as any);

            const distance = await arcDistance(seeker, nearest, "miles");

            const nearStation = await Promise.all(
                points.features.map(
                    async (x) =>
                        (await arcDistance(
                            x as any,
                            station.properties.geometry,
                            "miles",
                        )) <
                        distance +
                            convertRadius(
                                $hidingRadius,
                                $hidingRadiusUnits,
                                "miles",
                            ),
                ),
            );
            const filtered = points.features.filter(
                (_, index) => nearStation[index],
            );

            const circles = filtered.map((x) =>
                turf.circle(x as any, distance, {
                    units: "miles",
                }),
            );

            if (question.data.hiderCloser) {
                mapData = safeUnion(
                    turf.featureCollection([
                        ...mapData.features,
                        holedMask(turf.featureCollection(circles)),
                    ]),
                );
            } else {
                mapData = safeUnion(
                    turf.featureCollection([...mapData.features, ...circles]),
                );
            }
        }

        if (mapData.type !== "FeatureCollection") {
            mapData = {
                type: "FeatureCollection",
                features: [mapData],
            };
        }
        return mapData;
    }

    if (_.isEqual(mapData, BLANK_GEOJSON)) {
        toast.warning(
            "The hider cannot be in this hiding zone. This wasn't eliminated on the sidebar as its absence was caused by multiple criteria.",
        );
    }

    showGeoJSON(mapData);

    if (autoZoom.get()) {
        if (animateMapMovements.get()) {
            map?.flyToBounds(bounds);
        } else {
            map?.fitBounds(bounds);
        }
    }

    const element: HTMLDivElement | null = document.querySelector(
        `[data-station-id="${station.properties.properties.id}"]`,
    );

    if (element) {
        element.scrollIntoView({
            behavior: "smooth",
            block: "center",
        });
        element.classList.add("selected-card-background-temporary");

        setTimeout(() => {
            element.classList.remove("selected-card-background-temporary");
        }, 5000);
    }

    return notices;
}
