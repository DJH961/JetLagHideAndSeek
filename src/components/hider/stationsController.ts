/**
 * Loads, filters and draws the possible stations. Runs outside React, so it
 * keeps working while the Stations panel is closed.
 */
import * as turf from "@turf/turf";
import * as L from "leaflet";
import _ from "lodash";
import { atom } from "nanostores";
import { toast } from "react-toastify";

import { STATION_PANE, stationPane } from "@/components/map/lineOverlay";
import { isDark } from "@/lib/appearance";
import {
    customStations,
    disabledStations,
    displayHidingZones,
    displayHidingZonesOptions,
    displayHidingZonesStyle,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    leafletMapContext,
    mergeDuplicates,
    questionFinishedMapData,
    trainStations,
    useCustomStations,
} from "@/lib/context";
import { tokenColor } from "@/lib/hiderController";
import type { StationCircle, StationPlace } from "@/maps/api";
import { extractStationLabel, lngLatToText, safeUnion } from "@/maps/geo-utils";
import { loadLines } from "@/maps/lines";
import { loadStations } from "@/maps/stations";

import { computeZones, errorText, selectionProcess } from "./zones";

/** Above this, single zones would blend into one opaque mass. */
const MANY_ZONES = 60;

export type LoadStatus =
    | { state: "idle" }
    | { state: "loading" }
    | { state: "error"; message: string };

const IDLE: LoadStatus = { state: "idle" };
const LOADING: LoadStatus = { state: "loading" };
const CANCELLED: LoadStatus = { state: "error", message: "Cancelled." };

export const zoneStatus = atom<LoadStatus>(IDLE);
export const zoneNotices = atom<string[]>([]);
export const selectionStatus = atom<LoadStatus>(IDLE);
export const selectionNotices = atom<string[]>([]);
/** The station whose zone is looked at on its own; "" for all. */
export const selectedStation = atom<string>("");

let zoneRequest: AbortController | null = null;
let selectionRequest: AbortController | null = null;

const removeHidingZones = (map: L.Map) =>
    map.eachLayer((layer: any) => {
        if (layer.hidingZones) map.removeLayer(layer);
    });

const stationPopup = (place: any) => {
    const element = document.createElement("b");
    element.textContent = `${extractStationLabel(place)} (${lngLatToText(place.geometry.coordinates)})`;
    return element;
};

const showGeoJSON = (
    map: L.Map,
    geoJSONData: any,
    options: L.GeoJSONOptions = {},
) => {
    const color = tokenColor("--ring");
    const layer = L.geoJSON(geoJSONData, {
        style: { color, fillColor: color, fillOpacity: 0.08, weight: 1.5 },
        pointToLayer: (point, latlng) =>
            L.circleMarker(latlng, { radius: 5 }).bindPopup(
                stationPopup(point),
            ),
        ...options,
    });
    // @ts-expect-error This is intentionally added as a check
    layer.hidingZones = true;
    layer.addTo(map);
};

/** Small when zoomed out, so hundreds of stops don't merge into one blob. */
const dotRadius = (zoom: number) => Math.min(4, Math.max(1.5, zoom - 10.5));

/** A dot which selects the station's zone when tapped. */
const zoneDot = (
    color: string,
    circle: StationCircle,
    at = pointOf(circle.properties),
) => {
    const dot = L.circleMarker(at, {
        pane: STATION_PANE,
        radius: 4,
        color,
        fillColor: color,
        fillOpacity: 1,
        weight: 1,
    }).on("click", () => selectedStation.set(circle.properties.properties.id));

    let map: L.Map | undefined;
    const resize = () => map && dot.setRadius(dotRadius(map.getZoom()));
    dot.on("add", () => {
        map = (dot as any)._map;
        resize();
        map?.on("zoomend", resize);
    });
    dot.on("remove", () => map?.off("zoomend", resize));
    return dot;
};

const pointOf = ({ geometry }: StationPlace) =>
    [geometry.coordinates[1], geometry.coordinates[0]] as [number, number];

/** A station's locations: one dot each, tied together by a line. */
const stationMarks = (color: string, circle: StationCircle) => {
    const { stops } = circle.properties;
    if (!stops) return [zoneDot(color, circle)];
    const hub = pointOf(circle.properties);
    return [
        ...stops.map((stop) =>
            L.polyline([hub, pointOf(stop)], {
                pane: STATION_PANE,
                color,
                weight: 3,
                opacity: 0.7,
                interactive: false,
            }),
        ),
        ...stops.map((stop) => zoneDot(color, circle, pointOf(stop))),
    ];
};

const drawMarks = (map: L.Map, circles: StationCircle[]) => {
    stationPane(map);
    const color = tokenColor("--ring");
    const marks = L.layerGroup(circles.flatMap((c) => stationMarks(color, c)));
    // @ts-expect-error This is intentionally added as a check
    marks.hidingZones = true;
    marks.addTo(map);
};

const drawAll = (map: L.Map, circles: StationCircle[], style: string) => {
    if (style === "no-display" || circles.length === 0) return;
    if (style === "stations") {
        drawMarks(map, circles);
        return;
    }
    if (style === "no-overlap") {
        showGeoJSON(map, safeUnion(turf.featureCollection(circles)));
        return;
    }
    if (circles.length <= MANY_ZONES) {
        showGeoJSON(map, turf.featureCollection(circles), {
            onEachFeature: (feature, layer) => {
                layer.on("click", () =>
                    selectedStation.set(feature.properties.properties.id),
                );
            },
        });
        drawMarks(map, circles);
        return;
    }
    showGeoJSON(map, safeUnion(turf.featureCollection(circles)), {
        interactive: false,
    });
    drawMarks(map, circles);
};

const loadZones = () => {
    zoneRequest?.abort();
    zoneNotices.set([]);

    const mapData = questionFinishedMapData.get();
    if (!leafletMapContext.get() || !displayHidingZones.get() || !mapData) {
        zoneStatus.set(IDLE);
        return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    zoneRequest = controller;
    zoneStatus.set(LOADING);

    computeZones(mapData, signal)
        .then(({ circles, notices }) => {
            if (signal.aborted) return;
            trainStations.set(circles);
            zoneNotices.set(notices);
            zoneStatus.set(IDLE);
            notices.forEach((notice) =>
                toast.warning(notice, { toastId: notice }),
            );
            // Ready before the first question about a line needs them
            loadStations()
                .then((places) => loadLines(places))
                .catch(() => {});
        })
        .catch((error) => {
            if (signal.aborted) return;
            console.log("Error in hiding zone initialization:", error);
            zoneStatus.set({ state: "error", message: errorText(error) });
        });
};

const drawZones = () => {
    selectionRequest?.abort();
    selectionStatus.set(IDLE);
    selectionNotices.set([]);

    const map = leafletMapContext.get();
    if (!map) return;
    if (!displayHidingZones.get()) {
        removeHidingZones(map);
        return;
    }

    const stations = trainStations.get();
    const selected = selectedStation.get();

    if (!selected) {
        const disabled = new Set(disabledStations.get());
        try {
            removeHidingZones(map);
            drawAll(
                map,
                stations.filter(
                    (x) => !disabled.has(x.properties.properties.id),
                ),
                displayHidingZonesStyle.get(),
            );
        } catch (error) {
            console.log("Error while drawing hiding zones:", error);
            toast.error("Could not draw the hiding zones", {
                toastId: "hiding-zone-draw-error",
            });
        }
        return;
    }

    const station = _.find(
        stations,
        (c) => c.properties.properties.id === selected,
    );
    if (!station) {
        // Filtered out since it was chosen
        selectedStation.set("");
        return;
    }
    const mapData = questionFinishedMapData.get();
    if (!mapData) return;

    const controller = new AbortController();
    const { signal } = controller;
    selectionRequest = controller;
    selectionStatus.set(LOADING);

    selectionProcess(
        station,
        map,
        stations,
        (data: any) => {
            removeHidingZones(map);
            showGeoJSON(map, data);
        },
        mapData,
        hidingRadius.get(),
        hidingRadiusUnits.get(),
        signal,
    )
        .then((notices) => {
            if (signal.aborted) return;
            selectionNotices.set(notices);
            selectionStatus.set(IDLE);
        })
        .catch((error) => {
            if (signal.aborted) return;
            console.log("Error in hiding zone selection:", error);
            selectionStatus.set({ state: "error", message: errorText(error) });
        });
};

/** Several settings changing at once start one run. */
const soon = (run: () => void) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return () => {
        clearTimeout(timer);
        timer = setTimeout(run, 0);
    };
};

const reload = soon(loadZones);
const redraw = soon(drawZones);

export const retryZones = reload;
export const retrySelection = redraw;
export const cancelZones = () => {
    zoneRequest?.abort();
    zoneStatus.set(CANCELLED);
};
export const cancelSelection = () => {
    selectionRequest?.abort();
    selectionStatus.set(CANCELLED);
};

let started = false;

export const startStationsController = () => {
    if (started || typeof window === "undefined") return;
    started = true;

    [
        leafletMapContext,
        questionFinishedMapData,
        displayHidingZones,
        displayHidingZonesOptions,
        hidingRadius,
        hidingRadiusUnits,
        useCustomStations,
        includeDefaultStations,
        customStations,
        mergeDuplicates,
    ].forEach((store) => store.listen(reload));
    [
        leafletMapContext,
        questionFinishedMapData,
        displayHidingZones,
        displayHidingZonesStyle,
        hidingRadius,
        hidingRadiusUnits,
        disabledStations,
        selectedStation,
        trainStations,
        isDark,
    ].forEach((store) => store.listen(redraw));

    reload();
    redraw();
};
