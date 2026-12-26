import { useStore } from "@nanostores/react";
import { Label } from "@radix-ui/react-label";
import * as React from "react";

import CustomInitDialog from "@/components/CustomInitDialog";
import { LatitudeLongitude } from "@/components/LatLngPicker";
import PresetsDialog from "@/components/PresetsDialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select } from "@/components/ui/select";
import {
    MENU_ITEM_CLASSNAME,
    SidebarMenuItem,
} from "@/components/ui/sidebar-l";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
    customInitPreference,
    displayHidingZones,
    drawingQuestionKey,
    hiderMode,
    questions,
    triggerLocalRefresh,
    updateQuestionData,
} from "@/lib/context";
import {
    determineMeasuringBoundary,
    findAdminZoneInfo,
} from "@/maps/questions/measuring";
import {
    determineUnionizedStrings,
    type MeasuringQuestion,
    measuringQuestionSchema,
    NO_GROUP,
} from "@/maps/schema";

import { QuestionCard } from "./base";
import { cancelPrefill, PrefillStatus, runPrefill } from "./prefill";

export const MeasuringQuestionComponent = ({
    data,
    questionKey,
    sub,
    className,
}: {
    data: MeasuringQuestion;
    questionKey: number;
    sub?: string;
    className?: string;
}) => {
    useStore(triggerLocalRefresh);
    const $hiderMode = useStore(hiderMode);
    const $questions = useStore(questions);
    const $displayHidingZones = useStore(displayHidingZones);
    const $drawingQuestionKey = useStore(drawingQuestionKey);
    const update = (patch: Record<string, unknown>) =>
        updateQuestionData(questionKey, patch);
    const $customInitPref = useStore(customInitPreference);
    const [customDialogOpen, setCustomDialogOpen] = React.useState(false);
    const label = `Measuring
    ${
        $questions
            .filter((q) => q.id === "measuring")
            .map((q) => q.key)
            .indexOf(questionKey) + 1
    }`;

    let questionSpecific = <></>;

    switch (data.type) {
        case "admin-measure":
            questionSpecific = (
                <>
                    <SidebarMenuItem className={MENU_ITEM_CLASSNAME}>
                        <Select
                            trigger="OSM Zone"
                            options={{
                                2: "OSM Zone 2 (Country)",
                                3: "OSM Zone 3 (region in Japan)",
                                4: "OSM Zone 4 (prefecture in Japan)",
                                5: "OSM Zone 5",
                                6: "OSM Zone 6",
                                7: "OSM Zone 7",
                                8: "OSM Zone 8",
                                9: "OSM Zone 9",
                                10: "OSM Zone 10",
                            }}
                            value={(
                                (data as any).cat?.adminLevel ?? 4
                            ).toString()}
                            onValueChange={(value) =>
                                update({
                                    cat: {
                                        ...(data as any).cat,
                                        adminLevel: parseInt(value),
                                        zoneName: undefined,
                                    },
                                })
                            }
                            disabled={!data.drag}
                        />
                    </SidebarMenuItem>
                    <SidebarMenuItem className={MENU_ITEM_CLASSNAME}>
                        <AdminZoneNameDisplay
                            data={data}
                            questionKey={questionKey}
                        />
                    </SidebarMenuItem>
                </>
            );
            break;
        case "mcdonalds":
        case "seven11":
            questionSpecific = (
                <span className="px-2 text-center text-orange-500">
                    This question will eliminate hiding zones that don&apos;t
                    fit the criteria. When you click on a zone, the parts of
                    that zone that don&apos;t satisfy the criteria will be
                    eliminated.
                </span>
            );
            break;
        case "aquarium":
        case "hospital":
        case "peak":
        case "museum":
        case "theme_park":
        case "zoo":
        case "cinema":
        case "library":
        case "golf_course":
        case "consulate":
        case "park":
            questionSpecific = (
                <span className="px-2 text-center text-orange-500">
                    This question will only influence the map when you click on
                    a hiding zone in the hiding zone sidebar.
                </span>
            );
            break;
        case "custom-measure":
            if (data.drag) {
                questionSpecific = (
                    <>
                        <p className="px-2 mb-1 text-center text-orange-500">
                            To modify the measuring question, enable it:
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
                                presetTypeHint={data.type}
                            />
                        </div>
                    </>
                );
            }
            break;
    }

    const startCustom = (prefill: boolean) => {
        const source: any = data;
        const geo = (features: unknown) => ({
            type: "custom-measure",
            geo: {
                ...(source.geo ?? { type: "FeatureCollection" }),
                features,
            },
        });

        if (!prefill) {
            cancelPrefill(questionKey);
            update(geo([]));
            return;
        }

        runPrefill(questionKey, async () =>
            geo((await determineMeasuringBoundary(source)) || []),
        );
    };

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
            <CustomInitDialog
                open={customDialogOpen}
                onOpenChange={setCustomDialogOpen}
                onBlank={() => {
                    setCustomDialogOpen(false);
                    startCustom(false);
                }}
                onPrefill={() => {
                    setCustomDialogOpen(false);
                    startCustom(true);
                }}
            />
            <SidebarMenuItem className={MENU_ITEM_CLASSNAME}>
                <Select
                    trigger="Measuring Type"
                    options={Object.fromEntries(
                        measuringQuestionSchema.options
                            .filter((x) => x.description === NO_GROUP)
                            .flatMap((x) =>
                                determineUnionizedStrings(x.shape.type),
                            )
                            .map((x) => [(x._def as any).value, x.description]),
                    )}
                    groups={measuringQuestionSchema.options
                        .filter((x) => x.description !== NO_GROUP)
                        .map((x) => [
                            x.description,
                            Object.fromEntries(
                                determineUnionizedStrings(x.shape.type).map(
                                    (x) => [
                                        (x._def as any).value,
                                        x.description,
                                    ],
                                ),
                            ),
                        ])
                        .reduce(
                            (acc, [key, value]) => {
                                const values = {
                                    disabled: !$displayHidingZones,
                                    options: value,
                                };

                                if (acc[key]) {
                                    acc[key].options = {
                                        ...acc[key].options,
                                        ...value,
                                    };
                                } else {
                                    acc[key] = values;
                                }

                                return acc;
                            },
                            {} as Record<
                                string,
                                {
                                    disabled: boolean;
                                    options: Record<string, string>;
                                }
                            >,
                        )}
                    value={data.type}
                    onValueChange={(value) => {
                        if (value === "custom-measure") {
                            if ($customInitPref === "ask") {
                                setCustomDialogOpen(true);
                                return;
                            }
                            startCustom($customInitPref === "prefill");
                            return;
                        }
                        cancelPrefill(questionKey);
                        update({
                            type: value,
                            ...(value === "admin-measure" &&
                                !(data as any).cat && {
                                    cat: { adminLevel: 4 },
                                }),
                        });
                    }}
                    disabled={!data.drag}
                />
            </SidebarMenuItem>
            <PrefillStatus questionKey={questionKey} />
            {questionSpecific}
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
            <div className="flex gap-2 items-center p-2">
                <Label className="font-semibold text-lg">Result</Label>
                <ToggleGroup
                    className="grow"
                    type="single"
                    value={data.hiderCloser ? "closer" : "further"}
                    onValueChange={(value: "closer" | "further") =>
                        update({ hiderCloser: value === "closer" })
                    }
                    disabled={!!$hiderMode || !data.drag}
                >
                    <ToggleGroupItem value="further">
                        Hider Further
                    </ToggleGroupItem>
                    <ToggleGroupItem value="closer">
                        Hider Closer
                    </ToggleGroupItem>
                </ToggleGroup>
            </div>
        </QuestionCard>
    );
};

const AdminZoneNameDisplay = ({
    data,
    questionKey,
}: {
    data: MeasuringQuestion;
    questionKey: number;
}) => {
    const adminLevel = (data as any).cat?.adminLevel ?? 4;
    const request = `${data.lat},${data.lng},${adminLevel}`;
    const [attempt, setAttempt] = React.useState(0);
    const [result, setResult] = React.useState<{
        request: string;
        name?: string;
        error?: boolean;
    } | null>(null);

    React.useEffect(() => {
        let cancelled = false;
        setResult(null);
        findAdminZoneInfo(data.lat, data.lng, adminLevel).then(
            (zoneInfo) => {
                if (cancelled) return;
                setResult({ request, name: zoneInfo?.name });

                // Update the zone name in the data
                const current: any = questions
                    .get()
                    .find((q) => q.key === questionKey)?.data;
                if (
                    zoneInfo &&
                    current?.cat &&
                    current.cat.zoneName !== zoneInfo.name
                ) {
                    updateQuestionData(questionKey, {
                        cat: { ...current.cat, zoneName: zoneInfo.name },
                    });
                }
            },
            () => {
                // Failed lookups are memoized; forget them so Retry works.
                (findAdminZoneInfo as any).cache?.clear?.();
                if (!cancelled) setResult({ request, error: true });
            },
        );
        return () => {
            cancelled = true;
        };
    }, [request, attempt]);

    const current = result?.request === request ? result : null;

    if (!current) {
        return (
            <div className="flex items-center justify-center w-full h-[3rem]">
                <span
                    aria-label="Loading zone"
                    className="size-6 animate-spin rounded-full border-2 border-current border-t-transparent"
                />
            </div>
        );
    }

    if (current.error) {
        return (
            <div className="flex items-center justify-center gap-2 w-full min-h-[3rem] text-sm">
                <span className="text-red-400">Could not load the zone.</span>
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

    if (current.name === undefined) {
        return (
            <div className="flex items-center justify-center w-full h-[3rem] text-muted-foreground text-sm">
                No zone found
            </div>
        );
    }

    return (
        <div className="flex flex-col items-center w-full h-[3rem]">
            <Label className="text-xs text-muted-foreground">Zone</Label>
            <span className="font-medium text-sm truncate max-w-full">
                {current.name}
            </span>
        </div>
    );
};
