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
import { bringIntoView } from "@/components/map/view";
import { isDark } from "@/lib/appearance";
import { areaSwitches } from "@/lib/areaChange";
import { startAskedNear } from "@/lib/askedNear";
import {
    autoZoom,
    customStations,
    disabledStations,
    displayHidingZones,
    displayHidingZonesOptions,
    displayHidingZonesStyle,
    disregardedStations,
    drawingQuestionKey,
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
import { hider, hidesLocation } from "@/lib/hider";
import { tokenColor } from "@/lib/hiderController";
import { drawArea, mapPick } from "@/lib/mapOverlays";
import { onSatellite } from "@/lib/mapStyle";
import { openPage } from "@/lib/panelPages";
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

import { choosing, letteredStops, pickStop } from "./stationChoice";
import {
    forgetZones,
    hasKept,
    keepZones,
    keptZones,
    mapKey,
    onMap,
    zoneKey,
} from "./zoneCache";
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
const CANCELLED: LoadStatus = { state: "error", message: "Canceled." };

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

/** Takes the map there, and marks it with a way to its page. */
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
        title: `${station.name}. All about it`,
        zIndexOffset: 3000,
    })
        .on("click", () => {
            openPage("stations", "station", "half");
        })
        .addTo(map);
    const { lat, lng } = station;
    const zone =
        selectedStation.get() === station.id &&
        displayHidingZones.get() &&
        autoZoom.get() &&
        trainStations
            .get()
            .find((x) => x.properties.properties.id === station.id);
    if (zone) bringIntoView(map, boundsOf(zone));
    else {
        bringIntoView(map, L.latLngBounds([[lat, lng]]), {
            zoom: Math.max(map.getZoom(), 15),
        });
    }
};

const boundsOf = (area: any) => {
    const [west, south, east, north] = turf.bbox(area);
    return L.latLngBounds([
        [south, west],
        [north, east],
    ]);
};

/** Brings the hider's own choice into the part of the map left free. */
const lookAt = (
    places: { lat: number; lng: number }[],
    metres: number,
    maxZoom?: number,
) => {
    const map = leafletMapContext.get();
    if (!map || !autoZoom.get() || !places.length) return;
    const bounds = L.latLngBounds([]);
    for (const { lat, lng } of places) {
        bounds.extend(L.latLng(lat, lng).toBounds(2 * metres));
    }
    bringIntoView(map, bounds, { maxZoom });
};

let stopMarks: L.LayerGroup | null = null;

/** The stops to choose from, with the letters of their buttons. */
const drawChoice = () => {
    stopMarks?.remove();
    stopMarks = null;
    const map = leafletMapContext.get();
    const { choice } = choosing.get();
    if (!map || !choice || !hider.get().enabled) return;
    stopMarks = L.layerGroup(
        letteredStops(choice).map(({ stop, letter, nearest }) =>
            L.marker([stop.lat, stop.lng], {
                icon: L.divIcon({
                    className: `jl-stop${nearest ? " jl-stop-near" : ""}`,
                    iconSize: [44, 44],
                    iconAnchor: [22, 22],
                    html: `<span>${letter}</span>`,
                }),
                title: `Stop ${letter}`,
                alt: `Stop ${letter}`,
                zIndexOffset: nearest ? 4100 : 4000,
            }).on("click", () => pickStop(stop)),
        ),
    ).addTo(map);
};

let zoneRequest: AbortController | null = null;
let selectionRequest: AbortController | null = null;

const removeHidingZones = (map: L.Map, keepOutline = false) => {
    dotsNow = [];
    zonesNow = [];
    map.eachLayer((layer: any) => {
        if (!layer.hidingZones) return;
        if (keepOutline && layer === outlineLayer) return;
        map.removeLayer(layer);
    });
    if (!keepOutline) outlineLayer = null;
};

/** Bright on satellite images, also in light mode. */
const markColor = (faint = false) =>
    onSatellite.get()
        ? faint
            ? "#D5DCE3"
            : "#8CC8FF"
        : tokenColor(faint ? "--muted-foreground" : "--ring");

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
    const color = markColor();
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

/** How far from a dot a finger still counts, in pixels: less in a crowd. */
export const dotReach = (zoom: number) =>
    Math.min(22, Math.max(8, (zoom - 9) * 4));

/** What a tap can select, as drawn at the moment. */
let dotsNow: { id: string; at: [number, number] }[] = [];
let zonesNow: StationCircle[] = [];

const pointOf = ({ geometry }: StationPlace) =>
    [geometry.coordinates[1], geometry.coordinates[0]] as [number, number];

const locationsOf = ({ properties }: StationCircle) =>
    (properties.stops ?? [properties]).map(pointOf);

/** Per station a dot at each of its locations, tied together by lines. */
const drawMarks = (
    map: L.Map,
    circles: StationCircle[],
    { faint = false, tappable = true } = {},
) => {
    const color = markColor(faint);
    const base = {
        renderer: dotCanvas(map),
        pane: STATION_PANE,
        color,
        interactive: false,
    };
    const dots: L.CircleMarker[] = [];
    const ties: L.Polyline[] = [];
    const radius = dotRadius(map.getZoom());
    for (const circle of circles) {
        const { id } = circle.properties.properties;
        const hub = pointOf(circle.properties);
        for (const at of locationsOf(circle)) {
            if (tappable) dotsNow.push({ id, at });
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
    const marks = L.layerGroup([...ties, ...dots]);
    // @ts-expect-error This is intentionally added as a check
    marks.hidingZones = true;
    marks.on("add", () => {
        map.on("zoomend", resize);
    });
    marks.on("remove", () => {
        map.off("zoomend", resize);
    });
    marks.addTo(map);
};

const isIn = (zone: any, { lat, lng }: L.LatLng) =>
    turf.booleanPointInPolygon([lng, lat], zone);

/** A tap means something else while drawing or picking a place. */
const isBusy = () =>
    !!mapPick.get().pick || drawArea.get() || drawingQuestionKey.get() !== -1;

/** The nearest dot, else the zone tapped into; next to all, none. */
export const tapMap = (map: L.Map, event: L.LeafletMouseEvent) => {
    if (isBusy()) return;
    const target = event.originalEvent?.target as Element | null;
    // The lines lie above the dots
    if (target?.closest?.(".leaflet-jl-shown-lines-pane")) return;
    const at = event.latlng.wrap();
    const near = _.minBy(
        dotsNow.map((dot) => ({
            id: dot.id,
            far: map
                .latLngToContainerPoint(dot.at)
                .distanceTo(event.containerPoint),
        })),
        "far",
    );
    const zone = _.minBy(
        zonesNow.filter((x) => isIn(x, at)),
        (x) => turf.distance(x.properties, [at.lng, at.lat]),
    );
    const id =
        near && near.far <= dotReach(map.getZoom())
            ? near.id
            : zone?.properties.properties.id;
    if (id) {
        selectedStation.set(id);
        return;
    }
    // An area or arrow of something else
    if (target?.closest?.(".leaflet-interactive")) return;
    const selected = trainStations
        .get()
        .find((x) => x.properties.properties.id === selectedStation.get());
    // Looking around in the zone keeps it
    if (selected && isIn(selected, at)) return;
    shownStation.set(null);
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
        // Taps are matched by position, see `tapMap`
        showGeoJSON(map, turf.featureCollection(circles), {
            interactive: false,
        });
        drawMarks(map, circles);
        zonesNow = circles;
        return;
    }
    drawMarks(map, circles);
    drawOutline(map, circles);
};

let outline: { key: string; shape: Feature } | null = null;
let outlineRequest: AbortController | null = null;
let shownOutline: { shape: Feature; color: string } | null = null;

/** The edge around many zones follows once it is worked out. */
const drawOutline = (map: L.Map, circles: StationCircle[]) => {
    const show = (shape: Feature) => {
        const old = outlineLayer;
        const color = markColor();
        const same =
            shownOutline?.shape === shape && shownOutline.color === color;
        if (old && same && map.hasLayer(old)) return;
        outlineLayer = showGeoJSON(map, shape, { interactive: false });
        shownOutline = { shape, color };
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
        const color = markColor(true);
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
    drawMarks(map, circles, { faint: true });
};

/** While one station is searched, only its dots are drawn. */
const drawSearched = (map: L.Map) => {
    removeHidingZones(map);
    const found = searchState.get();
    if (found?.state !== "ready") return;
    drawMarks(map, [{ ...found.zone, properties: found.place } as any], {
        tappable: false,
    });
};

/** The state which `trainStations` belongs to, once complete. */
let shownKey: string | null = null;
/** How long the list waits for answers which are still loading. */
const ANSWERS_WAIT_MS = 8000;
let waitingSince: number | null = null;
let waiting: ReturnType<typeof setTimeout> | undefined;

/** Those of the area before are nowhere in the new one. */
const dropZones = () => {
    zoneRequest?.abort();
    shownKey = null;
    waitingSince = null;
    selectedStation.set("");
    shownStation.set(null);
    trainStations.set([]);
};

const loadZones = () => {
    zoneRequest?.abort();
    clearTimeout(waiting);
    zoneNotices.set([]);

    if (!leafletMapContext.get() || !displayHidingZones.get()) {
        zoneStatus.set(IDLE);
        return;
    }
    const key = zoneKey();
    if (shownKey === key) {
        waitingSince = null;
        zoneStatus.set(IDLE);
        return;
    }
    const mapData = questionFinishedMapData.get();
    if (hasKept(key)) {
        waitingSince = null;
        void restoreZones(key);
        return;
    }
    if (!mapData) {
        // Not worked out yet, or nothing is left
        const coming = mapGeoJSON.get() && onMap.get()?.key !== mapKey();
        zoneStatus.set(coming ? LOADING : IDLE);
        return;
    }
    // Each answer which arrives would start it all over
    if (onMap.get()?.key !== mapKey()) {
        waitingSince ??= Date.now();
        const left = waitingSince + ANSWERS_WAIT_MS - Date.now();
        if (left > 0) {
            zoneStatus.set(LOADING);
            waiting = setTimeout(loadZones, Math.min(left, 200));
            return;
        }
    }
    waitingSince = null;
    // Only a list with every answer is worth remembering
    const shown = onMap.get();
    const allOnMap = shown?.key === mapKey() && !shown.failed;

    const controller = new AbortController();
    const { signal } = controller;
    zoneRequest = controller;
    zoneStatus.set(LOADING);

    computeZones(mapData, signal)
        .then(({ circles, notices }) => {
            if (signal.aborted) return;
            const complete = !notices.length && allOnMap && zoneKey() === key;
            shownKey = complete ? key : null;
            if (complete) keepZones(key, circles);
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

/** Nothing has changed since it was worked out, such as after a reload. */
const restoreZones = async (key: string) => {
    const controller = new AbortController();
    const { signal } = controller;
    zoneRequest = controller;
    zoneStatus.set(LOADING);
    let circles: StationCircle[] | null = null;
    try {
        const places = await loadStations(signal);
        circles = keptZones(key, places);
        if (circles) void loadLines(places).catch(() => {});
    } catch (error) {
        if (signal.aborted) return;
        console.log(error);
    }
    if (signal.aborted) return;
    if (!circles) {
        // The stations are others by now
        forgetZones();
        loadZones();
        return;
    }
    shownKey = key;
    trainStations.set(circles);
    zoneStatus.set(IDLE);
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
    const own = hider.get();
    // A hider about to tap needs every station, not the one looked at
    const selected =
        own.enabled && mapPick.get().pick ? "" : selectedStation.get();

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
        stations,
        (data: any) => {
            removeHidingZones(map);
            showGeoJSON(map, data);
        },
        offMapStaysOpen(mapData, station),
        zoneRadius.get(),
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
        mapGeoJSON,
        questionFinishedMapData,
        onMap,
        displayHidingZones,
        displayHidingZonesOptions,
        zoneRadius,
        hidingRadiusUnits,
        useCustomStations,
        includeDefaultStations,
        customStations,
        mergeDuplicates,
        disabledStations,
    ].forEach((store) =>
        (store as { listen: (run: () => void) => () => void }).listen(reload),
    );
    const left = () => {
        dropZones();
        reload();
    };
    areaSwitches.listen(left);
    // Another area was agreed on, and its border is on its way
    mapGeoJSON.listen((area) => !area && left());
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
        onSatellite,
        stationSearch,
        searchState,
        showOtherStations,
        mapPick,
    ].forEach((store) =>
        (store as { listen: (run: () => void) => () => void }).listen(redraw),
    );
    hider.listen((next, previous) => {
        if (
            next.enabled === previous?.enabled &&
            next.station === previous?.station
        ) {
            return;
        }
        // A station only looked at has the same colours as the chosen one
        selectedStation.set("");
        shownStation.set(null);
        redraw();
        const { station, enabled } = next;
        if (enabled && station && station !== previous?.station) {
            lookAt(
                [station],
                turf.convertLength(
                    zoneRadius.get(),
                    hidingRadiusUnits.get(),
                    "meters",
                ),
            );
        }
    });
    hidesLocation.listen(() => {
        // A station looked at may well be the hider's own
        selectedStation.set("");
        shownStation.set(null);
    });
    choosing.listen(({ choice }, previous) => {
        if (!choice || choice === previous?.choice) return;
        // The map goes along with the question which stop it is
        selectedStation.set("");
        shownStation.set(null);
        lookAt(choice.stops, 40, 19);
    });
    choosing.listen(({ choice }, previous) => {
        if (choice !== previous?.choice) drawChoice();
    });
    // One selection at a time, whoever sets which of the two: a station with
    // its zone is also marked, and another mark, or none, ends the zone
    selectedStation.listen((id, previous) => {
        const found = trainStations
            .get()
            .find((x) => x.properties.properties.id === id);
        if (!id || !found) {
            const shown = shownStation.get()?.id;
            if (id || shown === previous) shownStation.set(null);
            return;
        }
        const [lng, lat] = found.properties.geometry.coordinates;
        const name = String(extractStationLabel(found.properties));
        shownStation.set({ id, name, lat, lng });
    });
    shownStation.listen((shown) => {
        const selected = selectedStation.get();
        if (selected && shown?.id !== selected) selectedStation.set("");
        showMark();
    });
    let tapped: L.Map | null = null;
    const onTap = (event: L.LeafletMouseEvent) => tapMap(tapped!, event);
    leafletMapContext.subscribe((map) => {
        tapped?.off("click", onTap);
        tapped = map;
        map?.on("click", onTap);
        showMark();
        drawChoice();
    });
    stationSearch.listen((search) => {
        if (search) shownStation.set(null);
    });
    // Only joining and leaving: the room itself changes with every sync
    room.listen((next, previous) => {
        if (!next !== !previous) redraw();
    });
    startStationSearch();
    startAskedNear();

    reload();
    redraw();
};
