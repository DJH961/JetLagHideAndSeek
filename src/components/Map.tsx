import "leaflet/dist/leaflet.css";
import "leaflet-contextmenu/dist/leaflet.contextmenu.css";
import "leaflet-contextmenu";

import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import * as L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, ScaleControl, TileLayer } from "react-leaflet";
import { toast } from "react-toastify";

import {
    additionalMapGeoLocations,
    addQuestion,
    animateMapMovements,
    autoZoom,
    baseTileLayer,
    followMe,
    hiderMode,
    leafletMapContext,
    mapGeoJSON,
    mapGeoLocation,
    permanentOverlay,
    planningModeEnabled,
    polyGeoJSON,
    questionFinishedMapData,
    questions,
    thunderforestApiKey,
    updateQuestionData,
} from "@/lib/context";
import { createMapController, type MapSnapshot } from "@/lib/mapController";
import { cn } from "@/lib/utils";
import { determinePlanningPolygon, hiderifyQuestion, holedMask } from "@/maps";
import { determineMapBoundaries } from "@/maps/api";
import { BLANK_GEOJSON, CARTO_API_KEY } from "@/maps/api/constants";
import { combineAreas, computeQuestionArea } from "@/maps/engine";

import { DraggableMarkers } from "./DraggableMarkers";
import { LeafletFullScreenButton } from "./LeafletFullScreenButton";
import { MapPrint } from "./MapPrint";
import { PolygonDraw } from "./PolygonDraw";
import { Button } from "./ui/button";

const getTileLayer = (tileLayer: string, thunderforestApiKey: string) => {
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
            if (thunderforestApiKey)
                return (
                    <TileLayer
                        url={`https://tile.thunderforest.com/transport/{z}/{x}/{y}.png?apikey=${thunderforestApiKey}`}
                        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors; &copy; <a href="http://www.thunderforest.com/">Thunderforest</a>; Powered by Esri and Turf.js'
                        maxZoom={22}
                        minZoom={2}
                        noWrap
                    />
                );
            break;

        case "neighbourhood":
            if (thunderforestApiKey)
                return (
                    <TileLayer
                        url={`https://tile.thunderforest.com/neighbourhood/{z}/{x}/{y}.png?apikey=${thunderforestApiKey}`}
                        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors; &copy; <a href="http://www.thunderforest.com/">Thunderforest</a>; Powered by Esri and Turf.js'
                        maxZoom={22}
                        minZoom={2}
                        noWrap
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
    const $thunderforestApiKey = useStore(thunderforestApiKey);
    const $hiderMode = useStore(hiderMode);
    const $mapGeoJSON = useStore(mapGeoJSON);
    const $polyGeoJSON = useStore(polyGeoJSON);
    const $additionalMapGeoLocations = useStore(additionalMapGeoLocations);
    const $planningMode = useStore(planningModeEnabled);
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
                contextmenuWidth={140}
                contextmenuItems={[
                    {
                        text: "Add Radius",
                        callback: (e: any) =>
                            addQuestion({
                                id: "radius",
                                data: {
                                    lat: e.latlng.lat,
                                    lng: e.latlng.wrap().lng,
                                },
                            }),
                    },
                    {
                        text: "Add Thermometer",
                        callback: (e: any) => {
                            const destination = turf.destination(
                                [e.latlng.wrap().lng, e.latlng.lat],
                                5,
                                90,
                                {
                                    units: "miles",
                                },
                            );

                            addQuestion({
                                id: "thermometer",
                                data: {
                                    latA: e.latlng.lat,
                                    lngA: e.latlng.wrap().lng,
                                    latB: destination.geometry.coordinates[1],
                                    lngB: destination.geometry.coordinates[0],
                                },
                            });
                        },
                    },
                    {
                        text: "Add Tentacles",
                        callback: (e: any) => {
                            addQuestion({
                                id: "tentacles",
                                data: {
                                    lat: e.latlng.lat,
                                    lng: e.latlng.wrap().lng,
                                },
                            });
                        },
                    },
                    {
                        text: "Add Matching",
                        callback: (e: any) => {
                            addQuestion({
                                id: "matching",
                                data: {
                                    lat: e.latlng.lat,
                                    lng: e.latlng.wrap().lng,
                                },
                            });
                        },
                    },
                    {
                        text: "Add Measuring",
                        callback: (e: any) => {
                            addQuestion({
                                id: "measuring",
                                data: {
                                    lat: e.latlng.lat,
                                    lng: e.latlng.wrap().lng,
                                },
                            });
                        },
                    },
                    {
                        text: "Exclude Country",
                        callback: (e: any) => {
                            addQuestion({
                                id: "matching",
                                data: {
                                    lat: e.latlng.lat,
                                    lng: e.latlng.wrap().lng,
                                    same: false,
                                    cat: {
                                        adminLevel: 2,
                                    },
                                    type: "zone",
                                },
                            });
                        },
                    },
                    {
                        text: "Copy Coordinates",
                        callback: (e: any) => {
                            if (!navigator || !navigator.clipboard) {
                                toast.error(
                                    "Clipboard API not supported in your browser",
                                );
                                return;
                            }

                            const latitude = e.latlng.lat;
                            const longitude = e.latlng.wrap().lng;

                            toast.promise(
                                navigator.clipboard.writeText(
                                    `${Math.abs(latitude)}°${latitude > 0 ? "N" : "S"}, ${Math.abs(
                                        longitude,
                                    )}°${longitude > 0 ? "E" : "W"}`,
                                ),
                                {
                                    pending: "Writing to clipboard...",
                                    success: "Coordinates copied!",
                                    error: "An error occurred while copying",
                                },
                                { autoClose: 1000 },
                            );
                        },
                    },
                ]}
            >
                {getTileLayer($baseTileLayer, $thunderforestApiKey)}
                <DraggableMarkers />
                <div className="leaflet-top leaflet-right">
                    <div className="leaflet-control flex-col flex gap-2">
                        <LeafletFullScreenButton />
                    </div>
                </div>
                <PolygonDraw />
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
        [map, $baseTileLayer, $thunderforestApiKey],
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

        const draw = ({ area, planning, pending, revision }: MapSnapshot) => {
            map.eachLayer((layer: any) => {
                if (layer.questionKey || layer.questionKey === 0) {
                    map.removeLayer(layer);
                }
            });
            for (const { key, shape } of planning) {
                const geoJSONPlane = L.geoJSON(shape);
                // @ts-expect-error This is a check such that only this type of layer is removed
                geoJSONPlane.questionKey = key;
                geoJSONPlane.addTo(map);
            }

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

                map.eachLayer((layer: any) => {
                    if (layer.eliminationGeoJSON) {
                        // Hopefully only geoJSON layers
                        map.removeLayer(layer);
                    }
                });

                const g = L.geoJSON(maskData);
                // @ts-expect-error This is a check such that only this type of layer is removed
                g.eliminationGeoJSON = true;
                g.addTo(map);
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

                    if (animateMapMovements.get()) {
                        map.flyToBounds(bounds as any);
                    } else {
                        map.fitBounds(bounds as any);
                    }
                }
            }
        };

        const controller = createMapController(
            {
                computeArea: computeQuestionArea,
                combine: combineAreas,
                prepare: hiderifyQuestion,
                planning: (question) =>
                    determinePlanningPolygon(question, true),
            },
            {
                onChange: draw,
                // Show the hider's answers without refreshing the map again
                onPrepared: (key, patch) =>
                    updateQuestionData(key, patch, { silent: true }),
                onError: (error) => {
                    console.log(error);
                    toast.error("Could not update the map", {
                        toastId: "map-update-error",
                    });
                },
            },
        );
        controllerRef.current = controller;

        return () => {
            controller.destroy();
            controllerRef.current = null;
        };
    }, [map]);

    useEffect(() => {
        zoomWhenSettled.current = true;
        controllerRef.current?.update(questions.get(), $mapGeoJSON, {
            planningMode: $planningMode,
            hider: $hiderMode,
        });
    }, [map, $questions, $mapGeoJSON, $hiderMode, $planningMode]);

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
