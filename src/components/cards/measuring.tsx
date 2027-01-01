import { useStore } from "@nanostores/react";
import * as React from "react";

import CustomInitDialog from "@/components/CustomInitDialog";
import { LatitudeLongitude } from "@/components/LatLngPicker";
import { divisionOf, PlaceIcon, type PlaceValue } from "@/components/PlaceIcon";
import {
    customInitPreference,
    questions,
    triggerLocalRefresh,
    updateQuestionData,
} from "@/lib/context";
import { levelsInPlay, startLevel } from "@/lib/game/catalog";
import { houseRules } from "@/lib/game/ledger";
import { kindFields, valueOf } from "@/lib/game/rules";
import {
    determineMeasuringBoundary,
    findAdminZoneInfo,
} from "@/maps/questions/measuring";
import type { MeasuringQuestion } from "@/maps/schema";

import { answerText } from "./answerLabels";
import { Answers } from "./Answers";
import { QuestionCard } from "./base";
import {
    askedLine,
    findCategory,
    inSentence,
    rememberCategory,
} from "./categories";
import { CategoryGrid } from "./CategoryGrid";
import { CustomControls, ZoneLevel } from "./CustomControls";
import { Held } from "./Held";
import { cancelPrefill, PrefillStatus, runPrefill } from "./prefill";
import { ReferenceLine } from "./ReferenceLine";

const referenceLabel = (data: MeasuringQuestion) => {
    switch (data.type) {
        case "coastline":
            return "Seekers' nearest coast";
        case "sea-level":
            return "Seekers' height";
        case "admin-measure":
            return "Seekers' nearest border";
        case "highspeed-measure-shinkansen":
            return "Seekers' nearest high-speed line";
        case "custom-measure":
            return "Seekers' nearest item";
        case "local":
            return `Seekers' nearest ${inSentence(
                findCategory("measuring", valueOf(data)).name,
            )}`;
        default:
            return `Seekers' nearest ${findCategory(
                "measuring",
                data.type,
            ).name.replace(/^(?!McDonald)./, (x) => x.toLowerCase())}`;
    }
};

/** Keeps the zone name saved in the question up to date. */
const useZoneName = (data: MeasuringQuestion, questionKey: number) => {
    const adminLevel = (data as any).cat?.adminLevel ?? 4;
    const wanted = data.type === "admin-measure";
    React.useEffect(() => {
        if (!wanted) return;
        let cancelled = false;
        findAdminZoneInfo(data.lat, data.lng, adminLevel).then(
            (zone) => {
                const current: any = questions
                    .get()
                    .find((q) => q.key === questionKey)?.data;
                if (cancelled || !zone || !current?.cat) return;
                if (current.cat.zoneName !== zone.name) {
                    updateQuestionData(questionKey, {
                        cat: { ...current.cat, zoneName: zone.name },
                    });
                }
            },
            () => {}, // The reference line shows the failure
        );
        return () => {
            cancelled = true;
        };
    }, [wanted, data.lat, data.lng, adminLevel]);
};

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
    const rules = useStore(houseRules);
    const $customInitPref = useStore(customInitPreference);
    const [customDialogOpen, setCustomDialogOpen] = React.useState(false);
    const update = (patch: Record<string, unknown>) =>
        updateQuestionData(questionKey, patch);
    const question = { id: "measuring", key: questionKey, data } as const;
    useZoneName(data, questionKey);

    const startCustom = (prefill: boolean) => {
        const source: any = data;
        const geo = (features: unknown) => ({
            type: "custom-measure",
            local: undefined,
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

    const setCategory = (value: string) => {
        rememberCategory("measuring", value);
        if (value === valueOf(data)) return;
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
            local: undefined,
            ...kindFields("measuring", value),
            // A level left over would change which question of the book
            // this counts as
            cat:
                value === "admin-measure"
                    ? ((data as any).cat ?? {
                          adminLevel: startLevel("measuring", value, data, 4),
                      })
                    : undefined,
        });
    };

    return (
        <QuestionCard
            questionKey={questionKey}
            type="measuring"
            pickers={[
                {
                    control: "category",
                    icon: (
                        <PlaceIcon
                            value={valueOf(data) as PlaceValue}
                            kind="measuring"
                            division={divisionOf(
                                data,
                                (data as any).cat?.adminLevel,
                            )}
                        />
                    ),
                    label: askedLine("measuring", data) ?? "",
                    content: (close) => (
                        <CategoryGrid
                            kind="measuring"
                            at={data}
                            value={valueOf(data)}
                            onPick={(value) => {
                                close();
                                setCategory(value);
                            }}
                        />
                    ),
                },
            ]}
            answer={answerText(question)}
            sub={sub}
            className={className}
            locked={!data.drag}
            setLocked={(locked) => update({ drag: !locked })}
            hidden={data.hidden}
            setHidden={(hidden) => update({ hidden })}
            location={
                <LatitudeLongitude
                    latitude={data.lat}
                    longitude={data.lng}
                    onChange={(lat, lng) =>
                        update({
                            ...(lat !== null && { lat }),
                            ...(lng !== null && { lng }),
                        })
                    }
                    disabled={!data.drag || data.pinLocked}
                />
            }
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
            <PrefillStatus questionKey={questionKey} />
            {data.type === "admin-measure" && (
                <Held questionKey={questionKey} control="level">
                    <ZoneLevel
                        at={data}
                        allowed={levelsInPlay(
                            "measuring",
                            data.type,
                            data,
                            rules,
                        )}
                        level={(data as any).cat?.adminLevel ?? 4}
                        onChange={(adminLevel) =>
                            update({
                                cat: {
                                    ...(data as any).cat,
                                    adminLevel,
                                    zoneName: undefined,
                                },
                            })
                        }
                        disabled={!data.drag}
                    />
                </Held>
            )}
            <ReferenceLine question={question} label={referenceLabel(data)} />
            {data.type === "custom-measure" && data.drag && (
                <Held questionKey={questionKey} control="places">
                    <CustomControls
                        questionKey={questionKey}
                        data={data}
                        presetTypeHint={data.type}
                    />
                </Held>
            )}
            <Answers question={question} disabled={!data.drag} />
        </QuestionCard>
    );
};
