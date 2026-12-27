/**
 * Loads, filters and draws the possible stations. Runs outside React, so it
 * keeps working while the Stations panel is closed.
 */
import { persistentAtom } from "@nanostores/persistent";
import * as turf from "@turf/turf";
import type { Feature } from "geojson";
import * as L from "leaflet";
import _ from "lodash";
import { atom } from "nanostores";
import { toast } from "react-toastify";

import { fadeIn, fadeOut } from "@/components/map/fade";
import { STATION_PANE, stationPane } from "@/components/map/lineOverlay";
import { coveredHeight, TOP_INSET } from "@/components/map/view";
import { isDark, panel, panelSize } from "@/lib/appearance";
import {
    animateMapMovements,
    customStations,
    disabledStations,
    displayHidingZones,
    displayHidingZonesOptions,
    displayHidingZonesStyle,
    disregardedStations,
    hidingRadiusUnits,
    includeDefaultStations,
    leafletMapContext,
    mapGeoJSON,
    mergeDuplicates,
    questionFinishedMapData,
    trainStations,
    useCustomStations,
} from "@/lib/context";
import { houseRules } from "@/lib/game/ledger";
import { hider } from "@/lib/hider";
import { tokenColor } from "@/lib/hiderController";
import { mapPick } from "@/lib/mapOverlays";
import {
    searchState,
    startStationSearch,
    stationSearch,
} from "@/lib/searchStation";
import { room } from "@/lib/share/roomSession";
import { zoneRadius } from "@/lib/zoneRadius";
import type { StationCircle, StationPlace } from "@/maps/api";
import type { MapArea } from "@/maps/engine";
import { extractStationLabel, lngLatToText, safeUnion } from "@/maps/geo-utils";
import { loadLines } from "@/maps/lines";
import { serviceNotes } from "@/maps/service";
import { loadStations } from "@/maps/stations";

import {
    computeZones,
    errorText,
    selectionProcess,
    unionInSteps,
} from "./zones";

/** Above this, the circles of single zones would bury the map. */
const MANY_ZONES = 12;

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
/** Hiders see only their own station on the map unless this is on. */
export const showOtherStations = persistentAtom<boolean>(
    "showOtherStations",
    false,
    { encode: JSON.stringify, decode: JSON.parse },
);
/** The station marked with its name on the map, also one left out. */
export const shownStation = atom<{
    id: string;
    name: string;
    lat: number;
    lng: number;
} | null>(null);

let mark: L.Marker | null = null;

/** Takes the map there, marks it and offers the way back to the list. */
const showMark = () => {
    mark?.remove();
    mark = null;
    const map = leafletMapContext.get();
    const station = shownStation.get();
    if (!map || !station) return;
    const label = document.createElement("span");
    const note = serviceNotes.get()[station.id];
    label.textContent = [station.name, note, "\u2630"]
        .filter(Boolean)
        .join(" ");
    mark = L.marker([station.lat, station.lng], {
        icon: L.divIcon({
            className: "jl-shown",
            iconSize: [0, 0],
            html: label,
        }),
        title: `${station.name}. Back to the list`,
        zIndexOffset: 3000,
    })
        .on("click", () => {
            panelSize.set("half");
            panel.set("stations");
        })
        .addTo(map);
    // After the panel took its size
    setTimeout(() => {
        const zoom = Math.max(map.getZoom(), 15);
        // In the middle of what the panel leaves free
        const at = map
            .project([station.lat, station.lng], zoom)
            .add([0, coveredHeight(map) / 2]);
        map.setView(map.unproject(at, zoom), zoom, {
            animate: animateMapMovements.get(),
        });
    }, 250);
};

let zoneRequest: AbortController | null = null;
let selectionRequest: AbortController | null = null;

const removeHidingZones = (map: L.Map, keepOutline = false) => {
    map.eachLayer((layer: any) => {
        if (!layer.hidingZones) return;
        if (keepOutline && layer === outlineLayer) return;
        map.removeLayer(layer);
    });
    if (!keepOutline) outlineLayer = null;
};

/** Around many zones; stays until the next one is worked out. */
let outlineLayer: L.Layer | null = null;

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
    return layer;
};

/** Small when zoomed out, so hundreds of stops don't merge into one blob. */
const dotRadius = (zoom: number) => Math.min(4, Math.max(1.5, zoom - 10.5));

/** Hiders in a room never learn what the seekers ruled out. */
export const hidesDisregard = () => hider.get().enabled && !!room.get();

/**
 * All dots are one picture: as hundreds of elements they used up the graphics
 * memory of phones, which then left out whole parts of the screen.
 */
const canvases = new WeakMap<L.Map, L.Canvas>();
const dotCanvas = (map: L.Map) => {
    let canvas = canvases.get(map);
    if (!canvas) {
        canvas = L.canvas({ pane: stationPane(map) });
        canvases.set(map, canvas);
    }
    return canvas;
};

/** How far from a dot a finger still counts, in pixels. */
const DOT_REACH = 14;

const pointOf = ({ geometry }: StationPlace) =>
    [geometry.coordinates[1], geometry.coordinates[0]] as [number, number];

const locationsOf = ({ properties }: StationCircle) =>
    (properties.stops ?? [properties]).map(pointOf);

/** Per station a dot at each of its locations, tied together by lines. */
const drawMarks = (map: L.Map, circles: StationCircle[], faint = false) => {
    const color = tokenColor(faint ? "--muted-foreground" : "--ring");
    const base = {
        renderer: dotCanvas(map),
        pane: STATION_PANE,
        color,
        interactive: false,
    };
    const dots: L.CircleMarker[] = [];
    const ties: L.Polyline[] = [];
    const places: { id: string; at: [number, number] }[] = [];
    const radius = dotRadius(map.getZoom());
    for (const circle of circles) {
        const { id } = circle.properties.properties;
        const hub = pointOf(circle.properties);
        for (const at of locationsOf(circle)) {
            places.push({ id, at });
            if (circle.properties.stops) {
                ties.push(
                    L.polyline([hub, at], {
                        ...base,
                        weight: 3,
                        opacity: faint ? 0.35 : 0.7,
                    }),
                );
            }
            dots.push(
                L.circleMarker(at, {
                    ...base,
                    radius,
                    fillColor: color,
                    // Hollow as well as grey, so it doesn't rely on the colour
                    fillOpacity: faint ? 0 : 1,
                    opacity: faint ? 0.6 : 1,
                    weight: faint ? 1.5 : 1,
                }),
            );
        }
    }
    const resize = () => {
        const next = dotRadius(map.getZoom());
        dots.forEach((dot) => dot.setRadius(next));
    };
    /** Selects the station whose dot is tapped. */
    const onClick = (event: L.LeafletMouseEvent) => {
        const target = event.originalEvent?.target as Element | null;
        if (mapPick.get().pick) return;
        // The lines lie above the dots
        if (target?.closest?.(".leaflet-jl-shown-lines-pane")) return;
        const near = _.minBy(
            places.map(({ id, at }) => ({
                id,
                far: map
                    .latLngToContainerPoint(at)
                    .distanceTo(event.containerPoint),
            })),
            "far",
        );
        if (near && near.far <= DOT_REACH) selectedStation.set(near.id);
    };
    const marks = L.layerGroup([...ties, ...dots]);
    // @ts-expect-error This is intentionally added as a check
    marks.hidingZones = true;
    marks.on("add", () => {
        map.on("zoomend", resize);
        map.on("click", onClick);
    });
    marks.on("remove", () => {
        map.off("zoomend", resize);
        map.off("click", onClick);
    });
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
    drawMarks(map, circles);
    drawOutline(map, circles);
};

let outline: { key: string; shape: Feature } | null = null;
let outlineRequest: AbortController | null = null;
let shownOutline: Feature | null = null;

/** The edge around many zones follows once it is worked out. */
const drawOutline = (map: L.Map, circles: StationCircle[]) => {
    const show = (shape: Feature) => {
        const old = outlineLayer;
        if (old && shownOutline === shape && map.hasLayer(old)) return;
        outlineLayer = showGeoJSON(map, shape, { interactive: false });
        shownOutline = shape;
        fadeIn(outlineLayer);
        if (old) fadeOut(old);
    };
    const key = JSON.stringify([
        zoneRadius.get(),
        hidingRadiusUnits.get(),
        circles.map((x) => [
            x.properties.properties.id,
            x.properties.stops?.length,
        ]),
    ]);
    if (outline?.key === key) {
        show(outline.shape);
        return;
    }
    const controller = new AbortController();
    outlineRequest = controller;
    unionInSteps(circles, controller.signal)
        .then((shape) => {
            if (!shape || controller.signal.aborted) return;
            outline = { key, shape };
            show(shape);
        })
        .catch((error) => {
            if (!controller.signal.aborted) console.log(error);
        });
};

/** Grey and faint: still in the game, but ruled out by the seekers. */
const drawDisregarded = (
    map: L.Map,
    circles: StationCircle[],
    style: string,
) => {
    if (style === "no-display" || circles.length === 0) return;
    if (style === "zones" && circles.length <= MANY_ZONES) {
        const color = tokenColor("--muted-foreground");
        showGeoJSON(map, turf.featureCollection(circles), {
            interactive: false,
            style: {
                color,
                weight: 1,
                opacity: 0.5,
                dashArray: "4 6",
                fill: false,
            },
        });
    }
    drawMarks(map, circles, true);
};

/** While one station is searched, only its dots are drawn. */
const drawSearched = (map: L.Map) => {
    removeHidingZones(map);
    const found = searchState.get();
    if (found?.state !== "ready") return;
    drawMarks(map, [{ ...found.zone, properties: found.place } as any]);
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
    outlineRequest?.abort();
    selectionStatus.set(IDLE);
    selectionNotices.set([]);

    const map = leafletMapContext.get();
    if (!map) return;
    if (stationSearch.get()) {
        drawSearched(map);
        return;
    }
    if (!displayHidingZones.get()) {
        removeHidingZones(map);
        return;
    }

    const stations = trainStations.get();
    const selected = selectedStation.get();

    const own = hider.get();
    // While choosing, the others have to be there to tap
    const onlyMine =
        own.enabled &&
        !!own.station &&
        !showOtherStations.get() &&
        !mapPick.get().pick;
    if (onlyMine && !selected) {
        removeHidingZones(map);
        return;
    }

    if (!selected) {
        const disabled = new Set(disabledStations.get());
        const out = new Set(hidesDisregard() ? [] : disregardedStations.get());
        const inGame = stations.filter(
            (x) => !disabled.has(x.properties.properties.id),
        );
        try {
            const style = displayHidingZonesStyle.get();
            const left = inGame.filter(
                (x) => !out.has(x.properties.properties.id),
            );
            // Nothing blinks out while the new outline is worked out
            removeHidingZones(
                map,
                style === "zones" && left.length > MANY_ZONES,
            );
            drawAll(map, left, style);
            drawDisregarded(
                map,
                inGame.filter((x) => out.has(x.properties.properties.id)),
                style,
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
        offMapStaysOpen(mapData, station),
        zoneRadius.get(),
        hidingRadiusUnits.get(),
        signal,
        // Between the bar at the top and the open panel
        {
            paddingTopLeft: [0, TOP_INSET],
            paddingBottomRight: [0, coveredHeight(map)],
        },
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

/** With "zone" at the edge, the part of this zone off the map is not out. */
const offMapStaysOpen = (mapData: any, station: StationCircle) => {
    const game = mapGeoJSON.get() as MapArea | null;
    if (houseRules.get().edge !== "zone" || !game) return mapData;
    const off = turf.difference(
        turf.featureCollection([station as any, safeUnion(game)]),
    );
    if (!off) return mapData;
    const left = turf.difference(
        turf.featureCollection([safeUnion(mapData), off]),
    );
    return turf.featureCollection(left ? [left] : []);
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
        zoneRadius,
        hidingRadiusUnits,
        useCustomStations,
        includeDefaultStations,
        customStations,
        mergeDuplicates,
        disabledStations,
    ].forEach((store) => store.listen(reload));
    let edge = houseRules.get().edge;
    houseRules.listen((rules) => {
        if (rules.edge !== edge) reload();
        edge = rules.edge;
    });
    [
        leafletMapContext,
        questionFinishedMapData,
        displayHidingZones,
        displayHidingZonesStyle,
        zoneRadius,
        hidingRadiusUnits,
        disabledStations,
        disregardedStations,
        selectedStation,
        trainStations,
        isDark,
        stationSearch,
        searchState,
        showOtherStations,
        mapPick,
    ].forEach((store) =>
        (store as { listen: (run: () => void) => () => void }).listen(redraw),
    );
    hider.listen((next, previous) => {
        if (
            next.enabled !== previous?.enabled ||
            next.station?.id !== previous?.station?.id
        ) {
            redraw();
        }
        if (next.enabled !== previous?.enabled) shownStation.set(null);
    });
    selectedStation.listen((id) => {
        const found = trainStations
            .get()
            .find((x) => x.properties.properties.id === id);
        if (!found) {
            shownStation.set(null);
            return;
        }
        const [lng, lat] = found.properties.geometry.coordinates;
        const name = String(extractStationLabel(found.properties));
        shownStation.set({ id, name, lat, lng });
    });
    shownStation.listen(showMark);
    leafletMapContext.listen(showMark);
    stationSearch.listen((search) => {
        if (search) shownStation.set(null);
    });
    // Only joining and leaving: the room itself changes with every sync
    room.listen((next, previous) => {
        if (!next !== !previous) redraw();
    });
    startStationSearch();

    reload();
    redraw();
};
