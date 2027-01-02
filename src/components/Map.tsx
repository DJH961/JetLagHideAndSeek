import "leaflet/dist/leaflet.css";
import "leaflet-contextmenu/dist/leaflet.contextmenu.css";
import "leaflet-contextmenu";
import "./map/map.css";

import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import * as L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, ScaleControl } from "react-leaflet";
import { toast } from "react-toastify";

import { zoneStatus } from "@/components/hider/stationsController";
import { fadeIn, fadeOut, openSoftly } from "@/components/map/fade";
import { answerPreviews, startAnswerPreviews } from "@/lib/answerPreviews";
import { colorblindMode, isDark, questionColours } from "@/lib/appearance";
import { areaSwitches, areaTitle } from "@/lib/areaChange";
import {
    additionalMapGeoLocations,
    animateMapMovements,
    autoZoom,
    baseTileLayer,
    displayHidingZones,
    followMe,
    leafletMapContext,
    mapGeoJSON,
    mapGeoLocation,
    permanentOverlay,
    polyGeoJSON,
    questionFinishedMapData,
    questions,
    thunderforestApiKey,
    trainStations,
} from "@/lib/context";
import { gameClock, houseRules, sizeNow } from "@/lib/game/ledger";
import { startPhotoSpots } from "@/lib/game/photoSpotMap";
import { regionHere } from "@/lib/game/regionalGame";
import { gps, noGps } from "@/lib/gps";
import { hider, hidesLocation } from "@/lib/hider";
import { tokenColor } from "@/lib/hiderController";
import { createMapController, type MapSnapshot } from "@/lib/mapController";
import { onSatellite, toggleSatellite } from "@/lib/mapStyle";
import { breathe, movingPin } from "@/lib/pinMove";
import { isUntouchedArea } from "@/lib/prepareArea";
import { colorOf } from "@/lib/questionStyle";
import {
    searchState,
    stationSearch,
    zoneAnswer,
    zoneFit,
    zoneLeft,
} from "@/lib/searchStation";
import { incoming } from "@/lib/share/incoming";
import { readGameArea } from "@/lib/share/mapState";
import { room } from "@/lib/share/roomSession";
import { startTravelPreview } from "@/lib/travelPreview";
import { cn } from "@/lib/utils";
import { holedMask } from "@/maps";
import { determineMapBoundaries } from "@/maps/api";
import {
    BLANK_GEOJSON,
    CARTO_API_KEY,
    THUNDERFOREST_API_KEY,
} from "@/maps/api/constants";
import {
    combineAreas,
    combineSoftly,
    computeQuestionArea,
    maskOf,
} from "@/maps/engine";

import { DraggableMarkers } from "./DraggableMarkers";
import { mapDrawn } from "./hider/zoneCache";
import { fillContextMenu } from "./map/contextMenu";
import { CornerButtons, ShowMeButton } from "./map/CornerButtons";
import { LeaveFullscreen } from "./map/Fullscreen";
import { attachLineOverlay } from "./map/lineOverlay";
import { MapBar } from "./map/MapBar";
import { MapButtons } from "./map/MapButton";
import { attachMeasure } from "./map/measure";
import { MyPlaceMarker } from "./map/NoGps";
import { attachOverlays } from "./map/overlayLayers";
import { attachPinScale } from "./map/pinScale";
import { attachRoundOver } from "./map/roundOver";
import { RoundOver } from "./map/RoundOverFrame";
import { SatelliteButton } from "./map/SatelliteButton";
import { SatelliteLayer } from "./map/SatelliteLayer";
import { SmoothTiles } from "./map/SmoothTiles";
import { SyncButton } from "./map/SyncButton";
import { attachView } from "./map/view";
import { attachWalk } from "./map/walkLayer";
import { WalkLegend } from "./map/WalkLegend";
import { ZoomButtons } from "./map/ZoomButtons";
import { MapPrint } from "./MapPrint";
import { PolygonDraw } from "./PolygonDraw";
import { MapViews } from "./stations/MapViews";
import { SearchBar } from "./stations/SearchBar";
import { Button } from "./ui/button";

/** How long a change of the map may wait for the rest of it. */
const LONGEST_WAIT = 2000;

/** Shade over what is ruled out: unlike water, with a border of 3:1. */
const ELIMINATED = {
    light: { color: "#1B2633", fillColor: "#34414F", fillOpacity: 0.45 },
    dark: { color: "#AFC3DA", fillColor: "#55677D", fillOpacity: 0.42 },
    satellite: { color: "#fff", fillColor: "#0B1118", fillOpacity: 0.6 },
};

/** Reports a tile server which refuses everything, such as an empty quota. */
const refusalHandlers = (onRefused: () => void) => {
    let failed = 0;
    return {
        tileload: () => {
            failed = 0;
        },
        tileerror: () => {
            failed++;
            if (failed === 6 && navigator.onLine) onRefused();
        },
    };
};

const getTileLayer = (
    tileLayer: string,
    thunderforestApiKey: string,
    onRefused: () => void,
) => {
    if (!CARTO_API_KEY && ["voyager", "light", "dark"].includes(tileLayer))
        tileLayer = "osmcarto";

    switch (tileLayer) {
        case "satellite":
            return (
                <SatelliteLayer
                    key={tileLayer}
                    eventHandlers={refusalHandlers(onRefused)}
                />
            );

        case "light":
            return (
                <SmoothTiles
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
                    url={`https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=${CARTO_API_KEY}`}
                    subdomains="abcd"
                    maxZoom={20} // This technically should be 6, but once the ratelimiting starts this can take over
                    minZoom={2}
                    noWrap
                />
            );

        case "dark":
            return (
                <SmoothTiles
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
                    url={`https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${CARTO_API_KEY}`}
                    subdomains="abcd"
                    maxZoom={20} // This technically should be 6, but once the ratelimiting starts this can take over
                    minZoom={2}
                    noWrap
                />
            );

        case "transport":
        case "transport-dark":
        case "neighbourhood":
            if (thunderforestApiKey)
                return (
                    <SmoothTiles
                        key={tileLayer}
                        url={`https://tile.thunderforest.com/${tileLayer}/{z}/{x}/{y}{r}.png?apikey=${thunderforestApiKey}`}
                        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://www.thunderforest.com/">Thunderforest</a>'
                        maxZoom={22}
                        minZoom={2}
                        noWrap
                        eventHandlers={refusalHandlers(onRefused)}
                    />
                );
            break;

        case "osmcarto":
            return (
                <SmoothTiles
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                    url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                    below={false}
                    maxZoom={19}
                    minZoom={2}
                    noWrap
                />
            );
    }

    return (
        <SmoothTiles
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
            url={`https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${CARTO_API_KEY}`}
            subdomains="abcd"
            maxZoom={20} // This technically should be 6, but once the ratelimiting starts this can take over
            minZoom={2}
            noWrap
        />
    );
};

export const Map = ({ className }: { className?: string }) => {
    const $mapGeoLocation = useStore(mapGeoLocation);
    const $questions = useStore(questions);
    const $baseTileLayer = useStore(baseTileLayer);
    const $thunderforestApiKey =
        useStore(thunderforestApiKey) || THUNDERFOREST_API_KEY;
    const $mapGeoJSON = useStore(mapGeoJSON);
    const $polyGeoJSON = useStore(polyGeoJSON);
    const $additionalMapGeoLocations = useStore(additionalMapGeoLocations);
    const $isDark = useStore(isDark);
    const [refused, setRefused] = useState(false);
    const layer =
        refused && $baseTileLayer !== "satellite" ? "voyager" : $baseTileLayer;
    const tiles =
        $isDark && layer === "voyager"
            ? "dark"
            : $isDark && layer === "transport"
              ? "transport-dark"
              : layer;
    // The dot for this phone is where the hider is
    const hidden = useStore(hidesLocation);
    const wantsMe = useStore(followMe);
    // Without GPS `NoGps.tsx` draws me
    const $followMe = !useStore(noGps) && wantsMe && !hidden;
    const $permanentOverlay = useStore(permanentOverlay);
    const $incoming = useStore(incoming);
    const map = useStore(leafletMapContext);

    const followMeMarkerRef = useMemo(
        () => ({ current: null as L.Marker | null }),
        [],
    );
    const geoWatchIdRef = useMemo(
        () => ({ current: null as number | null }),
        [],
    );

    const controllerRef = useRef<ReturnType<typeof createMapController> | null>(
        null,
    );
    const zoomWhenSettled = useRef(false);
    /** Another area was chosen: the map goes there, also without auto zoom. */
    const goThere = useRef(false);
    const [boundaryAttempt, setBoundaryAttempt] = useState(0);

    const displayMap = useMemo(
        () => (
            <MapContainer
                center={$mapGeoLocation.geometry.coordinates}
                zoom={5}
                className={cn("w-[500px] h-[500px]", className)}
                ref={leafletMapContext.set}
                // @ts-expect-error Typing doesn't update from react-contextmenu
                contextmenu={true}
                contextmenuWidth={200}
                zoomControl={false}
            >
                {getTileLayer(tiles, $thunderforestApiKey, () => {
                    if (!onSatellite.get()) return setRefused(true);
                    toggleSatellite();
                    toast.error("The satellite map cannot be loaded now", {
                        toastId: "satellite",
                    });
                })}
                <DraggableMarkers />
                <MyPlaceMarker />
                <CornerButtons>
                    <ZoomButtons />
                    <MapButtons>
                        <SatelliteButton />
                        <MapViews />
                        <ShowMeButton />
                        <SyncButton />
                    </MapButtons>
                    <LeaveFullscreen />
                </CornerButtons>
                <PolygonDraw />
                <MapBar />
                <WalkLegend />
                <SearchBar />
                <RoundOver />
                <ScaleControl position="bottomleft" />
                <MapPrint
                    position="topright"
                    sizeModes={["Current", "A4Portrait", "A4Landscape"]}
                    hideControlContainer={false}
                    hideClasses={[
                        "leaflet-full-screen-specific-name",
                        "leaflet-top",
                        "leaflet-control-easyPrint",
                        "leaflet-draw",
                    ]}
                    title="Print"
                />
            </MapContainer>
        ),
        [map, tiles, $thunderforestApiKey],
    );

    // Game area boundary: the latest selection wins
    useEffect(() => {
        if (!map || $mapGeoJSON) return;

        const errorToast = "map-boundary-error";
        toast.dismiss(errorToast);

        const polyGeoData = polyGeoJSON.get();
        if (polyGeoData) {
            mapGeoJSON.set(polyGeoData);
            return;
        }

        // Whoever opens an invitation is about to get another area
        if ($incoming && isUntouchedArea()) return;

        const controller = new AbortController();
        const { signal } = controller;
        const loadingToast = "map-boundary-loading";
        // Usually it is there at once
        const slow = setTimeout(
            () =>
                toast.loading(`Loading ${areaTitle(readGameArea())}…`, {
                    toastId: loadingToast,
                    // What is below stays usable, such as another area
                    style: { pointerEvents: "none" },
                }),
            700,
        );
        const loaded = () => {
            clearTimeout(slow);
            toast.dismiss(loadingToast);
        };

        determineMapBoundaries({ signal, priority: "core", quiet: true })
            .then((boundary) => {
                if (turf.coordAll(boundary).length === 0)
                    throw new Error("Empty boundary");
                if (!signal.aborted) mapGeoJSON.set(boundary);
            })
            .catch((error) => {
                if (signal.aborted) return;
                console.log(error);
                toast.error(
                    <div className="flex items-center justify-between gap-2">
                        <span>Could not load {areaTitle(readGameArea())}.</span>
                        <Button
                            variant="outline"
                            className="h-10"
                            onClick={() => {
                                toast.dismiss(errorToast);
                                setBoundaryAttempt((x) => x + 1);
                            }}
                        >
                            Try again
                        </Button>
                    </div>,
                    {
                        toastId: errorToast,
                        autoClose: false,
                        closeOnClick: false,
                    },
                );
            })
            .finally(() => {
                if (!signal.aborted) loaded();
            });

        return () => {
            controller.abort();
            loaded();
        };
    }, [
        map,
        $mapGeoJSON,
        $polyGeoJSON,
        $mapGeoLocation,
        $additionalMapGeoLocations,
        boundaryAttempt,
        $incoming,
    ]);

    useEffect(() => {
        if (!map) return;

        let drawnRevision: string | null = null;
        let shade: L.GeoJSON | null = null;
        const view = attachView(map);
        const shadeStyle = () => {
            const layer = baseTileLayer.get();
            if (layer === "satellite") return ELIMINATED.satellite;
            const dark =
                layer === "dark" ||
                (isDark.get() &&
                    (layer === "voyager" || layer === "transport"));
            return ELIMINATED[dark ? "dark" : "light"];
        };
        /** Shade and border of the zone while a station is searched. */
        let search: L.LayerGroup | null = null;
        let fitted = "";
        /** Whether the map ever went to the game area by itself. */
        let zoomed = false;
        const restyle = () => {
            shade?.setStyle(shadeStyle());
            drawSearch();
        };
        // Far past the screen, or its edge comes into view when zooming out
        const wide = L.svg({ padding: 1.5 }).addTo(map);
        (wide as any)._container.style.zIndex = "-1";
        const shadeOf = (mask: any) =>
            L.geoJSON(mask, {
                interactive: false,
                renderer: wide,
                style: { weight: 2.5, opacity: 1, ...shadeStyle() },
            } as L.GeoJSONOptions);
        const drawSearch = () => {
            search?.remove();
            search = null;
            const found = searchState.get();
            // The usual map stays until the zone is known
            if (!stationSearch.get() || found?.state !== "ready") {
                shade?.addTo(map);
                if (!stationSearch.get() && fitted) {
                    fitted = "";
                    const area = mapGeoJSON.get();
                    // Opened right into the zone, as after a reload, there is
                    // no view to go back to
                    if (!zoomed && autoZoom.get() && area) {
                        const [w, s, e, n] = turf.bbox(area);
                        zoomed = true;
                        view.showAll([
                            [s, w],
                            [n, e],
                        ]);
                    } else view.restore();
                }
                return;
            }
            shade?.remove();
            const dark = shadeStyle() === ELIMINATED.dark;
            // Hiders may look at one of their answers alone
            const own = !!stationSearch.get()?.hider;
            const { row, area } = zoneLeft(
                found,
                own ? zoneAnswer.get() : null,
            );
            const left = area ?? found.zone;
            const color =
                (row &&
                    colorOf(
                        questions.get().find((q) => q.key === row.key),
                        colorblindMode.get(),
                    )) ||
                "#14202B";
            const gone =
                left === found.zone
                    ? null
                    : turf.difference(
                          turf.featureCollection([found.zone, left]),
                      );
            const tint = (area: any, fillColor: string, fillOpacity: number) =>
                L.geoJSON(area, {
                    interactive: false,
                    style: { stroke: false, fillColor, fillOpacity },
                });
            search = L.layerGroup([
                shadeOf(holedMask(left)),
                // On dark tiles the shade alone hardly differs from the map
                ...(gone && dark
                    ? [tint(gone, "#05090D", 0.6), tint(left, "#fff", 0.16)]
                    : []),
                // What is left stands out from what the answers took away
                ...(left === found.zone
                    ? []
                    : [
                          L.geoJSON(left, {
                              interactive: false,
                              style: { color: "#fff", weight: 7, fill: false },
                          }),
                          L.geoJSON(left, {
                              interactive: false,
                              style: {
                                  color,
                                  weight: 3.5,
                                  fill: false,
                                  ...(row && { dashArray: "8 6" }),
                              },
                          }),
                      ]),
                L.geoJSON(found.zone, {
                    interactive: false,
                    style: { color: "#fff", weight: 8, fill: false },
                }),
                // The edge of the zone, clear on light and dark tiles
                L.geoJSON(found.zone, {
                    interactive: false,
                    style: {
                        color: own ? tokenColor("--ring") : "#14202B",
                        weight: 4,
                        fill: false,
                    },
                }),
            ]).addTo(map);
            const bbox = turf.bbox(found.zone);
            // Switching a question keeps the view the user chose
            if (bbox.join() === fitted) return;
            fitted = bbox.join();
            const [w, s, e, n] = bbox;
            view.fit(
                [
                    [s, w],
                    [n, e],
                ],
                animateMapMovements.get(),
            );
        };

        /** What decides about the area and the stations. */
        let drawnState = "";
        const stateOfMap = (area: MapSnapshot["area"]) =>
            JSON.stringify([
                area?.geometry,
                questions
                    .get()
                    .filter((q) => !q.data.hidden && q.data.answered !== false),
            ]);

        const draw = (snapshot: MapSnapshot) => {
            const { area, pending, revision } = snapshot;
            mapDrawn(snapshot);
            const state = revision === drawnRevision ? "" : stateOfMap(area);
            // Moving a draft changes nothing yet, and stations take a while
            if (state && state === drawnState) {
                drawnRevision = revision;
                zoomWhenSettled.current = false;
            }
            if (revision !== drawnRevision) {
                drawnState = state;
                // Nothing left: shade everything
                const mask = area ? maskOf(area) : BLANK_GEOJSON;
                const maskData: any = {
                    type: "FeatureCollection",
                    features: mask
                        ? "features" in mask
                            ? mask.features
                            : [mask]
                        : [],
                };

                const next = shadeOf(maskData);
                if (!search) {
                    next.addTo(map);
                    if (shade) fadeIn(next);
                }
                if (shade) fadeOut(shade);
                shade = next;
                drawnRevision = revision;

                questionFinishedMapData.set(area ? maskData : null);

                if (area) {
                    toast.dismiss("no-area-left");
                } else {
                    toast.error("No area left: check your answers", {
                        toastId: "no-area-left",
                    });
                }
            }

            if (pending === 0 && zoomWhenSettled.current) {
                zoomWhenSettled.current = false;
                const chosen = goThere.current;
                goThere.current = false;
                if (area && (autoZoom.get() || chosen) && !search) {
                    const bbox = turf.bbox(area);
                    const bounds = [
                        [bbox[1], bbox[0]],
                        [bbox[3], bbox[2]],
                    ];

                    zoomed = true;
                    view.autoZoom(
                        bounds as L.LatLngBoundsExpression,
                        animateMapMovements.get(),
                    );
                }
            }
        };

        const controller = createMapController(
            {
                computeArea: computeQuestionArea,
                combine: combineAreas,
                combineSoftly,
                breathe,
                patience: LONGEST_WAIT,
                moving: movingPin,
            },
            {
                onChange: draw,
                onError: (error) => {
                    console.log(error);
                    toast.error("Could not update the map", {
                        toastId: "map-update-error",
                    });
                },
            },
        );
        controllerRef.current = controller;
        const showNow = openSoftly(
            map,
            () =>
                drawnRevision !== null &&
                !Object.values(answerPreviews.get()).some(
                    (x) => x?.state === "loading",
                ) &&
                (!displayHidingZones.get() ||
                    trainStations.get().length > 0 ||
                    zoneStatus.get().state === "error"),
        );
        drawSearch();
        const stopSearchState = searchState.listen(drawSearch);
        const stopAlone = zoneAnswer.listen(drawSearch);
        const stopColours = questionColours.listen(drawSearch);
        const stopFit = zoneFit.listen(() => {
            if (stationSearch.get()?.hider) fitted = "";
            drawSearch();
        });
        const stopSearchMode = stationSearch.listen((mode) => {
            if (!mode) drawSearch();
        });
        const stopSwitches = areaSwitches.listen(() => {
            goThere.current = true;
        });
        // Another area was agreed on: nothing of the old one stays until its
        // border is here
        const stopBoundary = mapGeoJSON.listen((area) => {
            if (area) return;
            if (shade) fadeOut(shade);
            shade = null;
            drawnRevision = null;
            drawnState = "";
            questionFinishedMapData.set(null);
            goThere.current = true;
        });
        const stopDark = isDark.listen(restyle);
        const stopTiles = baseTileLayer.listen(restyle);
        map.attributionControl?.setPrefix(false);
        const detachOverlays = attachOverlays(map);
        const detachLines = attachLineOverlay(map);
        const detachMeasure = attachMeasure(map);
        const detachPinScale = attachPinScale(map);
        const detachWalk = attachWalk(map);
        const stopPhotoSpots = startPhotoSpots();
        const detachRoundOver = attachRoundOver();
        const stopPreviews = startAnswerPreviews();
        const stopTravel = startTravelPreview();
        fillContextMenu(map);
        const stopHider = hider.listen((next, previous) => {
            if (next.enabled !== previous?.enabled) fillContextMenu(map);
        });
        const stopHiding = hidesLocation.listen((hidden) => {
            fillContextMenu(map);
            if (!hidden) return;
            map.closePopup();
            // The part of the map on the screen would tell as well. After
            // the view of the own zone has closed, which moves the map back
            setTimeout(() => {
                const area = mapGeoJSON.get();
                if (!area || !hidesLocation.get()) return;
                const [west, south, east, north] = turf.bbox(area);
                view.showAll([
                    [south, west],
                    [north, east],
                ]);
            });
        });
        const stopRoom = room.listen((next, previous) => {
            if (!next !== !previous) fillContextMenu(map);
        });
        const stopRules = [gameClock, houseRules, sizeNow, regionHere].map(
            (store) =>
                (store as { listen: (run: () => void) => () => void }).listen(
                    () => fillContextMenu(map),
                ),
        );
        return () => {
            stopRules.forEach((stop) => stop());
            stopRoom();
            stopHider();
            stopHiding();
            wide.remove();
            stopPreviews();
            stopTravel();
            showNow();
            detachOverlays();
            detachLines();
            detachPinScale();
            detachMeasure();
            detachWalk();
            stopPhotoSpots();
            detachRoundOver();
            stopSwitches();
            stopBoundary();
            stopDark();
            stopTiles();
            stopSearchState();
            stopAlone();
            stopColours();
            stopFit();
            stopSearchMode();
            search?.remove();
            shade?.remove();
            view.destroy();
            controller.destroy();
            controllerRef.current = null;
        };
    }, [map]);

    useEffect(() => {
        zoomWhenSettled.current = true;
        controllerRef.current?.update(questions.get(), $mapGeoJSON);
    }, [map, $questions, $mapGeoJSON]);

    useEffect(() => {
        const handleFullscreenChange = () => {
            const mainElement: HTMLElement | null =
                document.querySelector("main");

            if (mainElement) {
                if (document.fullscreenElement) {
                    mainElement.classList.add("fullscreen");
                } else {
                    mainElement.classList.remove("fullscreen");
                }
            }
        };

        document.addEventListener("fullscreenchange", handleFullscreenChange);

        return () => {
            document.removeEventListener(
                "fullscreenchange",
                handleFullscreenChange,
            );
        };
    }, []);

    useEffect(() => {
        if (!map) return;
        if (!$followMe) {
            if (followMeMarkerRef.current) {
                map.removeLayer(followMeMarkerRef.current);
                followMeMarkerRef.current = null;
            }
            if (geoWatchIdRef.current !== null) {
                gps()?.clearWatch(geoWatchIdRef.current);
                geoWatchIdRef.current = null;
            }
            return;
        }

        const geolocation = gps();
        if (!geolocation) return;
        geoWatchIdRef.current = geolocation.watchPosition(
            (pos) => {
                const lat = pos.coords.latitude;
                const lng = pos.coords.longitude;
                if (followMeMarkerRef.current) {
                    followMeMarkerRef.current.setLatLng([lat, lng]);
                } else {
                    const marker = L.marker([lat, lng], {
                        icon: L.divIcon({
                            html: `<div class="text-blue-700 bg-white rounded-full border-2 border-blue-700 shadow w-5 h-5 flex items-center justify-center"><svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#2A81CB" opacity="0.5"/><circle cx="8" cy="8" r="3" fill="#2A81CB"/></svg></div>`,
                            className: "",
                        }),
                        zIndexOffset: 1000,
                    });
                    marker.addTo(map);
                    followMeMarkerRef.current = marker;
                }
            },
            (error) => {
                toast.error(
                    error.code === 1
                        ? "Location is blocked. Allow it for this site in your browser settings."
                        : "Unable to access your location.",
                    // The same as of the button which turned it on
                    { toastId: "show-me-error" },
                );
                followMe.set(false);
            },
            { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
        );
        return () => {
            if (followMeMarkerRef.current) {
                map.removeLayer(followMeMarkerRef.current);
                followMeMarkerRef.current = null;
            }
            if (geoWatchIdRef.current !== null) {
                gps()?.clearWatch(geoWatchIdRef.current);
                geoWatchIdRef.current = null;
            }
        };
    }, [$followMe, map]);

    useEffect(() => {
        if (!map) return;

        map.eachLayer((layer: any) => {
            if (layer.permanentGeoJSON) map.removeLayer(layer);
        });

        if ($permanentOverlay === null) return;

        try {
            const overlay = L.geoJSON($permanentOverlay, {
                interactive: false,

                // @ts-expect-error Type hints force a Layer to be returned, but Leaflet accepts null as well
                // eslint-disable-next-line @typescript-eslint/no-unused-vars
                pointToLayer(geoJsonPoint, latlng) {
                    return null;
                },

                style(feature) {
                    return {
                        color: feature?.properties?.stroke,
                        weight: feature?.properties?.["stroke-width"],
                        opacity: feature?.properties?.["stroke-opacity"],
                        fillColor: feature?.properties?.fill,
                        fillOpacity: feature?.properties?.["fill-opacity"],
                    };
                },
            });
            // @ts-expect-error This is a check such that only this type of layer is removed
            overlay.permanentGeoJSON = true;
            overlay.addTo(map);
            overlay.bringToBack();
        } catch (e) {
            toast.error(`Failed to display GeoJSON overlay: ${e}`);
        }
    }, [$permanentOverlay, map]);

    return displayMap;
};
