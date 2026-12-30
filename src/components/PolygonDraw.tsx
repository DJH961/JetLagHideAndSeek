import "leaflet-draw/dist/leaflet.draw.css";

import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import type {
    FeatureCollection,
    MultiPolygon,
    Polygon as GeoJSONPolygon,
} from "geojson";
import * as L from "leaflet";
import _ from "lodash";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FeatureGroup, Marker, Polygon, Polyline } from "react-leaflet";
import { EditControl } from "react-leaflet-draw";

import {
    areaSwitches,
    dropAreaChange,
    stationsAfter,
    withUndo,
} from "@/lib/areaChange";
import {
    autoSave,
    drawingQuestionKey,
    mapGeoJSON,
    polyGeoJSON,
    questionModified,
    questions,
    save,
    triggerLocalRefresh,
    updateQuestionData,
} from "@/lib/context";
import { clearForNewArea } from "@/lib/game/clearing";
import { isLocked } from "@/lib/game/ledger";
import { dropProposal, proposals, propose } from "@/lib/game/proposals";
import { areaText } from "@/lib/game/setupChange";
import { drawArea } from "@/lib/mapOverlays";
import { stationsForArea } from "@/lib/readyArea";
import { applyStations, readGameArea } from "@/lib/share/mapState";
import { CacheType, clearCache } from "@/maps/api";
import { lngLatToText } from "@/maps/geo-utils";
import type {
    CustomMatchingQuestion,
    CustomMeasuringQuestion,
    CustomTentacleQuestion,
    Question,
} from "@/maps/schema";

import { AskBar } from "./game/AskBar";
import { LatitudeLongitude } from "./LatLngPicker";
import { dotIcon } from "./map/pinIcon";
import { Dialog, DialogContent } from "./ui/dialog";
import { Input } from "./ui/input";
import {
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
} from "./ui/sidebar-l";

const swapCoordinates = (geojson: any) => {
    return JSON.parse(JSON.stringify(geojson), (key, value) => {
        if (
            Array.isArray(value) &&
            value.length >= 2 &&
            typeof value[0] === "number" &&
            typeof value[1] === "number"
        ) {
            return [value[1], value[0], ...value.slice(2)];
        }
        return value;
    });
};

/** Moves one custom point of the question that is being drawn. */
const movePoint = (
    key: number,
    point: any,
    lat: number | null,
    lng: number | null,
) => {
    const data: any = questions.get().find((q) => q.key === key)?.data;
    if (!data) return;

    const [oldLng, oldLat] = point.geometry.coordinates;
    const newLat = lat ?? oldLat;
    const newLng = lng ?? oldLng;
    if (!(Math.abs(newLat) <= 90 && Math.abs(newLng) <= 180)) return;

    const move = (feature: any): any => {
        if (feature.type === "FeatureCollection")
            return { ...feature, features: feature.features.map(move) };
        const coords = feature.geometry?.coordinates;
        if (
            feature.geometry?.type !== "Point" ||
            coords[0] !== oldLng ||
            coords[1] !== oldLat
        )
            return feature;
        return {
            ...feature,
            geometry: { ...feature.geometry, coordinates: [newLng, newLat] },
        };
    };

    if (data.places && data.locationType === "custom") {
        updateQuestionData(key, { places: data.places.map(move) });
    } else if (Array.isArray(data.geo)) {
        updateQuestionData(key, { geo: data.geo.map(move) });
    } else if (data.geo) {
        updateQuestionData(key, { geo: move(data.geo) });
    }
};

const TentacleMarker = ({
    point,
}: {
    point: CustomTentacleQuestion["places"][number];
}) => {
    const $autoSave = useStore(autoSave);
    const [open, setOpen] = useState(false);

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <Marker
                icon={dotIcon()}
                // @ts-expect-error This is passed to options, so it is not typed
                properties={point.properties}
                position={[
                    point.geometry.coordinates[1],
                    point.geometry.coordinates[0],
                ]}
                eventHandlers={{
                    click: () => {
                        setOpen(true);
                    },
                }}
            />
            <DialogContent>
                <div className="flex flex-col gap-2">
                    <Input
                        className="text-center !text-[17px] font-semibold mt-3"
                        value={point.properties?.name}
                        onChange={(e) => {
                            point.properties.name = e.target.value;
                            questionModified();
                        }}
                    />
                    <SidebarMenu>
                        <LatitudeLongitude
                            latitude={point.geometry.coordinates[1]}
                            longitude={point.geometry.coordinates[0]}
                            inlineEdit
                            onChange={(lat, lng) =>
                                movePoint(
                                    drawingQuestionKey.get(),
                                    point,
                                    lat,
                                    lng,
                                )
                            }
                        />
                        {!$autoSave && (
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    className="bg-primary text-primary-foreground p-2 rounded-md font-semibold mt-2"
                                    onClick={save}
                                >
                                    Save
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        )}
                    </SidebarMenu>
                </div>
            </DialogContent>
        </Dialog>
    );
};

const MatchingPointMarker = ({
    point,
}: {
    point: CustomMatchingQuestion["geo"][number];
}) => {
    const $autoSave = useStore(autoSave);
    const [open, setOpen] = useState(false);

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <Marker
                icon={dotIcon()}
                position={[
                    point.geometry.coordinates[1],
                    point.geometry.coordinates[0],
                ]}
                // @ts-expect-error This is passed to options, so it is not typed
                isDialog={true}
                eventHandlers={{
                    click: () => {
                        setOpen(true);
                    },
                }}
            />
            <DialogContent>
                <div className="flex flex-col gap-2">
                    <SidebarMenu>
                        <LatitudeLongitude
                            latitude={point.geometry.coordinates[1]}
                            longitude={point.geometry.coordinates[0]}
                            inlineEdit
                            onChange={(lat, lng) =>
                                movePoint(
                                    drawingQuestionKey.get(),
                                    point,
                                    lat,
                                    lng,
                                )
                            }
                        />
                        {!$autoSave && (
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    className="bg-primary text-primary-foreground p-2 rounded-md font-semibold mt-2"
                                    onClick={save}
                                >
                                    Save
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        )}
                    </SidebarMenu>
                </div>
            </DialogContent>
        </Dialog>
    );
};

const MeasuringPointMarker = ({
    point,
}: {
    point: CustomMeasuringQuestion["geo"]["features"][number];
}) => {
    const $autoSave = useStore(autoSave);
    const [open, setOpen] = useState(false);

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <Marker
                icon={dotIcon()}
                position={[
                    point.geometry.coordinates[1],
                    point.geometry.coordinates[0],
                ]}
                // @ts-expect-error This is passed to options, so it is not typed
                isDialog={true}
                eventHandlers={{
                    click: () => {
                        setOpen(true);
                    },
                }}
            />
            <DialogContent>
                <div className="flex flex-col gap-2">
                    <SidebarMenu>
                        <LatitudeLongitude
                            latitude={point.geometry.coordinates[1]}
                            longitude={point.geometry.coordinates[0]}
                            inlineEdit
                            onChange={(lat, lng) =>
                                movePoint(
                                    drawingQuestionKey.get(),
                                    point,
                                    lat,
                                    lng,
                                )
                            }
                        />
                        {!$autoSave && (
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    className="bg-primary text-primary-foreground p-2 rounded-md font-semibold mt-2"
                                    onClick={save}
                                >
                                    Save
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        )}
                    </SidebarMenu>
                </div>
            </DialogContent>
        </Dialog>
    );
};

export const PolygonDraw = () => {
    const $drawingQuestionKey = useStore(drawingQuestionKey);
    const $questions = useStore(questions);
    useStore(triggerLocalRefresh);
    const $drawArea = useStore(drawArea);
    const tools = $drawArea || $drawingQuestionKey !== -1;

    // Drawing the game area and a question's places exclude each other
    useEffect(() => {
        const stopArea = drawArea.listen((drawing) => {
            if (drawing) drawingQuestionKey.set(-1);
        });
        const stopKey = drawingQuestionKey.listen((key) => {
            if (key !== -1) drawArea.set(false);
        });
        return () => {
            stopArea();
            stopKey();
        };
    }, []);

    const featureRef = useRef<any | null>(null);

    const drawn = !!(
        useStore(proposals).area?.change.area as
            | { area?: { polygon?: unknown } }
            | undefined
    )?.area?.polygon;
    // Asked for or cancelled: the drawing is done with
    const wasDrawn = useRef(false);
    useEffect(() => {
        if (wasDrawn.current && !drawn) {
            featureRef.current?.clearLayers();
            drawArea.set(false);
        }
        wasDrawn.current = drawn;
    }, [drawn]);

    let question: Question | undefined;

    if ($drawingQuestionKey === -1) {
        L.drawLocal.draw.toolbar.buttons.polygon = "Draw the game area";
    } else {
        question = $questions.find((q) => q.key === $drawingQuestionKey);

        if (question?.data.drag === false) {
            drawingQuestionKey.set(-1);
        }
        if (question?.id === "matching") {
            L.drawLocal.draw.toolbar.buttons.polygon =
                "Draw the matching zone(s)!";
        }
        if (question?.id === "measuring") {
            L.drawLocal.draw.toolbar.buttons.polygon =
                "Draw the measuring zone(s)!";
        }
    }

    const onChange = () => {
        // The draw control may hold on to an old handler: look up the question anew.
        const question = questions
            .get()
            .find((q) => q.key === drawingQuestionKey.get());

        if (drawingQuestionKey.get() === -1) {
            if (!featureRef.current?._layers) return;
            const layers = featureRef.current._layers;
            const geoJSONs = Object.values(layers).map((layer: any) =>
                layer.toGeoJSON(),
            );
            const geoJSON = turf.featureCollection(
                geoJSONs,
            ) as FeatureCollection<GeoJSONPolygon | MultiPolygon>;

            // During a game the drawing waits until the other side agrees
            if (isLocked.get()) {
                if (!geoJSONs.length) return dropProposal("area");
                const now = readGameArea();
                const next = { ...now, location: null, polygon: geoJSON };
                const stations = stationsForArea(now.polygon, geoJSON);
                propose("area", areaText(now, next), {
                    area: { area: next, ...(stations && { stations }) },
                });
                return;
            }

            const place = () => {
                const stations = geoJSONs.length
                    ? stationsAfter(polyGeoJSON.get(), geoJSON, geoJSON as any)
                    : stationsForArea(polyGeoJSON.get(), geoJSON);
                dropAreaChange();
                mapGeoJSON.set(geoJSON);
                polyGeoJSON.set(geoJSON);
                if (stations) applyStations(stations);
                clearForNewArea();
                clearCache(CacheType.ZONE_CACHE);
                areaSwitches.set(areaSwitches.get() + 1);
            };
            if (geoJSONs.length) withUndo(place);
            else place();
        } else if (
            question?.id === "tentacles" &&
            question.data.locationType === "custom"
        ) {
            if (!featureRef.current?._layers) return;

            const layers = featureRef.current._layers;
            const geoJSONs = Object.values(layers).map((layer: any) => {
                const geoJSON = layer.toGeoJSON();
                geoJSON.properties = layer.options.properties;

                if (!geoJSON.properties) {
                    geoJSON.properties = {
                        name: lngLatToText(geoJSON.geometry.coordinates),
                    };
                }

                return geoJSON;
            });
            const geoJSON = turf.featureCollection(geoJSONs);

            const places = _.uniqBy(
                geoJSON.features as CustomTentacleQuestion["places"],
                (x) => x.geometry.coordinates.join(","),
            ); // Sometimes keys are duplicated
            if (featureRef.current) {
                Object.values(featureRef.current._layers).map((layer: any) => {
                    if (!layer.options.properties) {
                        featureRef.current.removeLayer(layer);
                    }
                });
            }
            updateQuestionData(question.key, { places });
        } else if (
            question?.id === "matching" &&
            question.data.type === "custom-zone"
        ) {
            if (!featureRef.current?._layers) return;

            const layers = featureRef.current._layers;
            const geoJSONs = Object.values(layers).map((layer: any) =>
                layer.toGeoJSON(),
            );
            const geoJSON = turf.combine(turf.featureCollection(geoJSONs))
                .features[0];

            const geo = geoJSON;
            if (featureRef.current) {
                Object.values(featureRef.current._layers).map((layer: any) => {
                    if (!layer.options.isSpecial) {
                        featureRef.current.removeLayer(layer);
                    }
                });
            }
            updateQuestionData(question.key, { geo });
        } else if (
            question?.id === "matching" &&
            question.data.type === "custom-points"
        ) {
            if (!featureRef.current?._layers) return;

            const layers = featureRef.current._layers;
            const geoJSONs = Object.values(layers).map((layer: any) =>
                layer.toGeoJSON(),
            );
            const geoJSON = turf.featureCollection(geoJSONs);

            const geo = _.uniqBy(
                geoJSON.features as CustomTentacleQuestion["places"],
                (x) => x.geometry.coordinates.join(","),
            ); // Sometimes keys are duplicated
            if (featureRef.current) {
                Object.values(featureRef.current._layers).map((layer: any) => {
                    if (!layer.options.isDialog) {
                        featureRef.current.removeLayer(layer);
                    }
                });
            }
            updateQuestionData(question.key, { geo });
        } else if (
            question?.id === "measuring" &&
            question.data.type === "custom-measure"
        ) {
            if (!featureRef.current?._layers) return;

            const layers = featureRef.current._layers;
            const geoJSONs = Object.values(layers).map((layer: any) =>
                layer.toGeoJSON(),
            );
            const geoJSON = turf.featureCollection(geoJSONs);

            const geo = turf.featureCollection(
                _.uniqBy(
                    geoJSON.features as CustomTentacleQuestion["places"],
                    (x) => x.geometry.coordinates.join(","),
                ),
            ); // Sometimes keys are duplicated
            if (featureRef.current) {
                Object.values(featureRef.current._layers).map((layer: any) => {
                    if (!layer.options.isSpecial && !layer.options.isDialog) {
                        featureRef.current.removeLayer(layer);
                    }
                });
            }
            updateQuestionData(question.key, { geo });
        }
    };

    useEffect(() => {
        if (featureRef.current && !tools) {
            featureRef.current.clearLayers();
        }
    }, [tools]);

    return (
        <FeatureGroup ref={featureRef}>
            {drawn &&
                createPortal(
                    <AskBar className="fixed inset-x-2 bottom-24 z-[1050] mx-auto max-w-md" />,
                    document.body,
                )}
            {question &&
                question.id === "tentacles" &&
                question.data.locationType === "custom" &&
                question.data.places.map((x) => (
                    <TentacleMarker
                        key={x.geometry.coordinates.join(",")}
                        point={x}
                    />
                ))}
            {question &&
                question.id === "matching" &&
                question.data.type === "custom-points" &&
                question.data.geo.map((x: any) => (
                    <MatchingPointMarker
                        key={x.geometry.coordinates.join(",")}
                        point={x}
                    />
                ))}
            {question &&
                question.id === "measuring" &&
                question.data.type === "custom-measure" &&
                turf
                    .flatten(question.data.geo)
                    .features.filter((x: any) => turf.getType(x) === "Point")
                    .map((x: any) => (
                        <MeasuringPointMarker
                            key={x.geometry.coordinates.join(",")}
                            point={x}
                        />
                    ))}
            {question &&
                question.id === "measuring" &&
                question.data.type === "custom-measure" &&
                turf
                    .flatten(question.data.geo)
                    .features.filter((x: any) => turf.getType(x) === "Polygon")
                    .map((x: any) => (
                        <Polygon
                            key={x.geometry.coordinates.join(",")}
                            positions={swapCoordinates(x.geometry.coordinates)}
                            // @ts-expect-error This is passed to options, so it is not typed
                            isSpecial={true}
                            stroke
                            pathOptions={{ color: "red" }}
                            fill={false}
                        />
                    ))}
            {question &&
                question.id === "measuring" &&
                question.data.type === "custom-measure" &&
                turf
                    .flatten(question.data.geo)
                    .features.filter(
                        (x: any) => turf.getType(x) === "LineString",
                    )
                    .map((x: any) => (
                        <Polyline
                            key={x.geometry.coordinates.join(",")}
                            positions={swapCoordinates(x.geometry.coordinates)}
                            // @ts-expect-error This is passed to options, so it is not typed
                            isSpecial={true}
                            stroke
                            pathOptions={{ color: "red" }}
                            fill={false}
                        />
                    ))}
            {question &&
                question.id === "matching" &&
                question.data.type === "custom-zone" &&
                question.data.geo &&
                (question.data.geo.type === "FeatureCollection"
                    ? turf.flatten(question.data.geo)
                    : turf.flatten(turf.featureCollection([question.data.geo]))
                ).features.map((x: any) => (
                    <Polygon
                        key={JSON.stringify(x)}
                        positions={swapCoordinates(x.geometry.coordinates)}
                        // @ts-expect-error This is passed to options, so it is not typed
                        isSpecial={true}
                        stroke
                        pathOptions={{ color: "red" }}
                        fill={false}
                    />
                ))}
            {tools && (
                <EditControl
                    // Its buttons are only set up when it is added
                    key={`${$drawingQuestionKey}:${(question?.data as any)?.type}`}
                    position="topright"
                    draw={{
                        rectangle: false,
                        circle: false,
                        circlemarker: false,
                        marker:
                            question?.id === "tentacles" ||
                            (question?.id === "matching" &&
                                question.data.type === "custom-points") ||
                            question?.id === "measuring"
                                ? { icon: dotIcon() }
                                : false,
                        polyline: question?.id === "measuring",
                        polygon:
                            question?.id === "tentacles" ||
                            (question?.id === "matching" &&
                                question.data.type === "custom-points")
                                ? false
                                : {
                                      shapeOptions: { fillOpacity: 0 },
                                  },
                    }}
                    onCreated={onChange}
                    onEdited={onChange}
                    onDeleted={onChange}
                />
            )}
        </FeatureGroup>
    );
};
