import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { useEffect, useState } from "react";

import { LatitudeLongitude } from "@/components/LatLngPicker";
import PresetsDialog from "@/components/PresetsDialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select } from "@/components/ui/select";
import {
    MENU_ITEM_CLASSNAME,
    SidebarMenuItem,
} from "@/components/ui/sidebar-l";
import { UnitSelect } from "@/components/UnitSelect";
import {
    drawingQuestionKey,
    hiderMode,
    questions,
    triggerLocalRefresh,
    updateQuestionData,
} from "@/lib/context";
import { cn, mapToObj } from "@/lib/utils";
import { findTentacleLocations } from "@/maps/api";
import { arcDistance } from "@/maps/geo-utils";
import {
    determineUnionizedStrings,
    NO_GROUP,
    type TentacleQuestion,
    tentacleQuestionSchema,
    type TraditionalTentacleQuestion,
} from "@/maps/schema";

import { QuestionCard } from "./base";
import { NumberInput } from "./NumberInput";
import { cancelPrefill, PrefillStatus, runPrefill } from "./prefill";

export const TentacleQuestionComponent = ({
    data,
    questionKey,
    sub,
    className,
}: {
    data: TentacleQuestion;
    questionKey: number;
    sub?: string;
    className?: string;
}) => {
    const $questions = useStore(questions);
    const $drawingQuestionKey = useStore(drawingQuestionKey);
    useStore(triggerLocalRefresh);
    const update = (patch: Record<string, unknown>) =>
        updateQuestionData(questionKey, patch);
    const label = `Tentacles
    ${
        $questions
            .filter((q) => q.id === "tentacles")
            .map((q) => q.key)
            .indexOf(questionKey) + 1
    }`;

    return (
        <QuestionCard
            questionKey={questionKey}
            label={label}
            sub={sub}
            className={className}
            collapsed={data.collapsed}
            setCollapsed={(collapsed) => {
                data.collapsed = collapsed; // Doesn't trigger a re-render so no need for questionModified
            }}
            locked={!data.drag}
            setLocked={(locked) => update({ drag: !locked })}
            hidden={data.hidden}
            setHidden={(hidden) => update({ hidden })}
        >
            <SidebarMenuItem>
                <div className={cn(MENU_ITEM_CLASSNAME, "gap-2 flex flex-row")}>
                    <NumberInput
                        className="rounded-md p-2 w-16"
                        value={data.radius}
                        onChange={(radius) => update({ radius })}
                        disabled={!data.drag}
                    />
                    <UnitSelect
                        unit={data.unit}
                        onChange={(unit) => update({ unit })}
                        disabled={!data.drag}
                    />
                </div>
            </SidebarMenuItem>
            <SidebarMenuItem className={MENU_ITEM_CLASSNAME}>
                <Select
                    trigger="Location Type"
                    options={Object.fromEntries(
                        tentacleQuestionSchema.options
                            .filter((x) => x.description === NO_GROUP)
                            .flatMap((x) =>
                                determineUnionizedStrings(x.shape.locationType),
                            )
                            .map((x) => [(x._def as any).value, x.description]),
                    )}
                    groups={Object.fromEntries(
                        tentacleQuestionSchema.options
                            .filter((x) => x.description !== NO_GROUP)
                            .map((x) => [
                                x.description,
                                Object.fromEntries(
                                    determineUnionizedStrings(
                                        x.shape.locationType,
                                    ).map((x) => [
                                        (x._def as any).value,
                                        x.description,
                                    ]),
                                ),
                            ]),
                    )}
                    value={data.locationType}
                    onValueChange={(value) => {
                        if (value !== "custom") {
                            cancelPrefill(questionKey);
                            update({ location: false, locationType: value });
                            return;
                        }
                        const source = data as TraditionalTentacleQuestion;
                        runPrefill(questionKey, async () => {
                            const prior = await findTentacleLocations(source);
                            return {
                                locationType: "custom",
                                places: prior.features.map((x) => ({
                                    ...x,
                                    properties: {
                                        ...x.properties,
                                        name:
                                            (x.properties as any)?.[
                                                "name:en"
                                            ] ?? x.properties?.name,
                                    },
                                })),
                                location: false,
                            };
                        });
                    }}
                    disabled={!data.drag}
                />
            </SidebarMenuItem>
            <PrefillStatus questionKey={questionKey} />
            {data.locationType === "custom" && data.drag && (
                <>
                    <p className="px-2 mb-1 text-center text-orange-500">
                        To modify tentacle locations, enable it:
                        <Checkbox
                            className="mx-1 my-1"
                            checked={$drawingQuestionKey === questionKey}
                            onCheckedChange={(checked) => {
                                if (checked) {
                                    drawingQuestionKey.set(questionKey);
                                } else {
                                    drawingQuestionKey.set(-1);
                                }
                            }}
                            disabled={!data.drag}
                        />
                        and use the buttons at the bottom left of the map.
                    </p>
                    <div className="flex justify-center mb-2">
                        <PresetsDialog
                            data={data}
                            presetTypeHint="custom-tentacles"
                        />
                    </div>
                </>
            )}
            <LatitudeLongitude
                latitude={data.lat}
                longitude={data.lng}
                colorName={data.color}
                onChange={(lat, lng) =>
                    update({
                        ...(lat !== null && { lat }),
                        ...(lng !== null && { lng }),
                    })
                }
                disabled={!data.drag}
            />
            <SidebarMenuItem className={MENU_ITEM_CLASSNAME}>
                <TentacleLocationSelector
                    data={data}
                    questionKey={questionKey}
                    disabled={!data.drag}
                />
            </SidebarMenuItem>
        </QuestionCard>
    );
};

const TentacleLocationSelector = ({
    data,
    questionKey,
    disabled,
}: {
    data: TentacleQuestion;
    questionKey: number;
    disabled: boolean;
}) => {
    const $hiderMode = useStore(hiderMode);
    const [attempt, setAttempt] = useState(0);
    const custom = data.locationType === "custom";
    const request = custom
        ? "custom"
        : `${data.locationType},${data.lat},${data.lng},${data.radius},${data.unit}`;
    const [loaded, setLoaded] = useState<{
        request: string;
        features?: any[];
    } | null>(null);
    const [filteredFeatures, setFilteredFeatures] = useState<any[] | null>(
        null,
    );

    useEffect(() => {
        if (custom) return;
        let cancelled = false;
        setLoaded(null);
        findTentacleLocations(data as TraditionalTentacleQuestion).then(
            (result) => {
                if (!cancelled)
                    setLoaded({ request, features: result.features });
            },
            () => {
                if (!cancelled) setLoaded({ request });
            },
        );
        return () => {
            cancelled = true;
        };
    }, [request, attempt]);

    const current = loaded?.request === request ? loaded : null;
    const places = custom ? data.places : current?.features;

    // Filter locations to only those within the radius of the primary location
    useEffect(() => {
        let cancelled = false;
        setFilteredFeatures(null);
        if (!places) return;

        const filterLocations = async () => {
            if (
                data.lat === null ||
                data.lng === null ||
                data.radius === undefined ||
                data.radius === null
            ) {
                if (!cancelled) setFilteredFeatures(places);
                return;
            }

            const center = turf.point([data.lng, data.lat]);
            const included = await Promise.all(
                places.map(async (feature: any) => {
                    const coords =
                        feature?.geometry?.coordinates ??
                        (feature?.properties?.lon && feature?.properties?.lat
                            ? [feature.properties.lon, feature.properties.lat]
                            : null);

                    if (!coords) return false;

                    return (
                        (await arcDistance(
                            center,
                            turf.point(coords),
                            data.unit,
                        )) <= data.radius
                    );
                }),
            );
            if (!cancelled) {
                setFilteredFeatures(
                    places.filter((_: any, index: number) => included[index]),
                );
            }
        };

        filterLocations();
        return () => {
            cancelled = true;
        };
    }, [places, data.lat, data.lng, data.radius, data.unit]);

    if (current && !current.features) {
        return (
            <div className="flex items-center justify-center gap-2 w-full text-sm">
                <span className="text-red-400">Could not load locations.</span>
                <Button
                    variant="outline"
                    className="h-10"
                    onClick={() => setAttempt((x) => x + 1)}
                >
                    Retry
                </Button>
            </div>
        );
    }

    const selected = data.location ? data.location.properties.name : null;
    const listed = filteredFeatures?.some(
        (f: any) => f.properties.name === selected,
    );

    return (
        <div className="flex flex-col gap-1 w-full">
            {!filteredFeatures && (
                <span className="text-sm text-muted-foreground">
                    Loading locations…
                </span>
            )}
            <Select
                trigger="Location"
                options={{
                    false: "Not Within",
                    // Keep the current pick selectable while the list loads
                    ...(selected ? { [selected]: selected } : {}),
                    ...mapToObj(filteredFeatures ?? [], (feature: any) => [
                        feature.properties.name,
                        feature.properties.name,
                    ]),
                }}
                value={selected ?? "false"}
                onValueChange={(value) => {
                    const location =
                        value === "false"
                            ? false
                            : filteredFeatures?.find(
                                  (feature: any) =>
                                      feature.properties.name === value,
                              );
                    if (location !== undefined)
                        updateQuestionData(questionKey, { location });
                }}
                disabled={!!$hiderMode || disabled}
            />
            {selected && filteredFeatures && !listed && (
                <span className="text-sm text-orange-500">
                    The selected location is not in the list for this radius.
                </span>
            )}
        </div>
    );
};
