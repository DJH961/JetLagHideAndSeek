import "leaflet/dist/leaflet.css";
import "leaflet-contextmenu/dist/leaflet.contextmenu.css";
import "leaflet-contextmenu";
import "./map/map.css";

import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import * as L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import {
    MapContainer,
    ScaleControl,
    TileLayer,
    ZoomControl,
} from "react-leaflet";
import { toast } from "react-toastify";

import { startAnswerPreviews } from "@/lib/answerPreviews";
import { isDark } from "@/lib/appearance";
import {
    additionalMapGeoLocations,
    animateMapMovements,
    autoZoom,
    baseTileLayer,
    followMe,
    leafletMapContext,
    mapGeoJSON,
    mapGeoLocation,
    permanentOverlay,
    polyGeoJSON,
    questionFinishedMapData,
    questions,
    thunderforestApiKey,
} from "@/lib/context";
import { hider } from "@/lib/hider";
import { createMapController, type MapSnapshot } from "@/lib/mapController";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { holedMask } from "@/maps";
import { determineMapBoundaries } from "@/maps/api";
import {
    BLANK_GEOJSON,
    CARTO_API_KEY,
    THUNDERFOREST_API_KEY,
} from "@/maps/api/constants";
import { combineAreas, computeQuestionArea } from "@/maps/engine";

import { DraggableMarkers } from "./DraggableMarkers";
import { LeafletFullScreenButton } from "./LeafletFullScreenButton";
import { fillContextMenu } from "./map/contextMenu";
import { attachLineOverlay } from "./map/lineOverlay";
import { MapBar } from "./map/MapBar";
import { attachOverlays } from "./map/overlayLayers";
import { attachView } from "./map/view";
import { MapPrint } from "./MapPrint";
import { PolygonDraw } from "./PolygonDraw";
import { Button } from "./ui/button";

/** Shade over what is ruled out: unlike water, with a border of 3:1. */
const ELIMINATED = {
    light: { color: "#1B2633", fillColor: "#34414F", fillOpacity: 0.45 },
    dark: { color: "#AFC3DA", fillColor: "#55677D", fillOpacity: 0.42 },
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
        case "light":
            return (
                <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors; &copy; <a href="https://carto.com/attributions">CARTO</a>; Powered by Esri and Turf.js'
                    url={`https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=${CARTO_API_KEY}`}
                    subdomains="abcd"
                    maxZoom={20} // This technically should be 6, but once the ratelimiting starts this can take over
                    minZoom={2}
                    noWrap
                />
            );

        case "dark":
            return (
                <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors; &copy; <a href="https://carto.com/attributions">CARTO</a>; Powered by Esri and Turf.js'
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
                    <TileLayer
                        key={tileLayer}
                        url={`https://tile.thunderforest.com/${tileLayer}/{z}/{x}/{y}{r}.png?apikey=${thunderforestApiKey}`}
                        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors; &copy; <a href="https://www.thunderforest.com/">Thunderforest</a>; Powered by Esri and Turf.js'
                        maxZoom={22}
                        minZoom={2}
                        noWrap
                        eventHandlers={refusalHandlers(onRefused)}
                    />
                );
            break;

        case "osmcarto":
            return (
                <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors; Powered by Esri and Turf.js'
                    url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                    maxZoom={19}
                    minZoom={2}
                    noWrap
                />
            );
    }

    return (
        <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors; &copy; <a href="https://carto.com/attributions">CARTO</a>; Powered by Esri and Turf.js'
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
    const layer = refused ? "voyager" : $baseTileLayer;
    const tiles =
        $isDark && layer === "voyager"
            ? "dark"
            : $isDark && layer === "transport"
              ? "transport-dark"
              : layer;
    const $followMe = useStore(followMe);
    const $permanentOverlay = useStore(permanentOverlay);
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
                {getTileLayer(tiles, $thunderforestApiKey, () =>
                    setRefused(true),
                )}
                <ZoomControl position="topright" />
                <DraggableMarkers />
                <div className="leaflet-top leaflet-right">
                    <div className="leaflet-control flex-col flex gap-2">
                        <LeafletFullScreenButton />
                    </div>
                </div>
                <PolygonDraw />
                <MapBar />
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

        let outdated = false;
        const loadingToast = toast.loading("Loading game area…");

        determineMapBoundaries()
            .then((boundary) => {
                if (turf.coordAll(boundary).length === 0)
                    throw new Error("Empty boundary");
                if (!outdated) mapGeoJSON.set(boundary);
            })
            .catch((error) => {
                console.log(error);
                if (outdated) return;
                toast.error(
                    <div className="flex items-center justify-between gap-2">
                        <span>Could not load the game area.</span>
                        <Button
                            variant="outline"
                            className="h-10"
                            onClick={() => {
                                toast.dismiss(errorToast);
                                setBoundaryAttempt((x) => x + 1);
                            }}
                        >
                            Retry
                        </Button>
                    </div>,
                    {
                        toastId: errorToast,
                        autoClose: false,
                        closeOnClick: false,
                    },
                );
            })
            .finally(() => toast.dismiss(loadingToast));

        return () => {
            outdated = true;
            toast.dismiss(loadingToast);
        };
    }, [
        map,
        $mapGeoJSON,
        $polyGeoJSON,
        $mapGeoLocation,
        $additionalMapGeoLocations,
        boundaryAttempt,
    ]);

    useEffect(() => {
        if (!map) return;

        let drawnRevision: string | null = null;
        let shade: L.GeoJSON | null = null;
        const view = attachView(map);
        const shadeStyle = () => {
            const layer = baseTileLayer.get();
            const dark =
                layer === "dark" ||
                (isDark.get() &&
                    (layer === "voyager" || layer === "transport"));
            return ELIMINATED[dark ? "dark" : "light"];
        };
        const restyle = () => shade?.setStyle(shadeStyle());

        const draw = ({ area, pending, revision }: MapSnapshot) => {
            if (revision !== drawnRevision) {
                // Nothing left: shade everything
                const mask = area ? holedMask(area) : BLANK_GEOJSON;
                const maskData: any = {
                    type: "FeatureCollection",
                    features: mask
                        ? "features" in mask
                            ? mask.features
                            : [mask]
                        : [],
                };

                const next = L.geoJSON(maskData, {
                    interactive: false,
                    style: { weight: 2.5, opacity: 1, ...shadeStyle() },
                }).addTo(map);
                shade?.remove();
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
                if (area && autoZoom.get()) {
                    const bbox = turf.bbox(area);
                    const bounds = [
                        [bbox[1], bbox[0]],
                        [bbox[3], bbox[2]],
                    ];

                    view.autoZoom(
                        bounds as L.LatLngBoundsExpression,
                        animateMapMovements.get(),
                    );
                }
            }
        };

        const controller = createMapController(
            { computeArea: computeQuestionArea, combine: combineAreas },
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
        const stopDark = isDark.listen(restyle);
        const stopTiles = baseTileLayer.listen(restyle);
        const detachOverlays = attachOverlays(map);
        const detachLines = attachLineOverlay(map);
        const stopPreviews = startAnswerPreviews();
        fillContextMenu(map);
        const stopHider = hider.listen((next, previous) => {
            if (next.enabled !== previous?.enabled) fillContextMenu(map);
        });
        const stopRoom = room.listen((next, previous) => {
            if (!next !== !previous) fillContextMenu(map);
        });
        return () => {
            stopRoom();
            stopHider();
            stopPreviews();
            detachOverlays();
            detachLines();
            stopDark();
            stopTiles();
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
                navigator.geolocation.clearWatch(geoWatchIdRef.current);
                geoWatchIdRef.current = null;
            }
            return;
        }

        geoWatchIdRef.current = navigator.geolocation.watchPosition(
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
            () => {
                toast.error("Unable to access your location.");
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
                navigator.geolocation.clearWatch(geoWatchIdRef.current);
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
