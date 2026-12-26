import { useStore } from "@nanostores/react";
import * as React from "react";
import { toast } from "react-toastify";

import CustomInitDialog from "@/components/CustomInitDialog";
import { LatitudeLongitude } from "@/components/LatLngPicker";
import { PlaceIcon } from "@/components/PlaceIcon";
import {
    customInitPreference,
    triggerLocalRefresh,
    updateQuestionData,
} from "@/lib/context";
import {
    determineMatchingBoundary,
    findMatchingPlaces,
} from "@/maps/questions/matching";
import type { MatchingQuestion } from "@/maps/schema";

import { answerText } from "./answerLabels";
import { Answers } from "./Answers";
import { QuestionCard } from "./base";
import { findCategory, rememberCategory } from "./categories";
import { CategoryGrid } from "./CategoryGrid";
import { CustomControls, ZoneLevel } from "./CustomControls";
import { cancelPrefill, PrefillStatus, runPrefill } from "./prefill";
import { ReferenceLine } from "./ReferenceLine";

const referenceLabel = (data: MatchingQuestion) => {
    switch (data.type) {
        case "zone":
        case "letter-zone":
        case "custom-zone":
            return "Seekers' zone";
        case "same-first-letter-station":
        case "same-length-station":
        case "same-train-line":
            return "Seekers' nearest station";
        case "custom-points":
            return "Seekers' nearest point";
        default:
            return `Seekers' nearest ${findCategory(
                "matching",
                data.type,
            ).name.toLowerCase()}`;
    }
};

export const MatchingQuestionComponent = ({
    data,
    questionKey,
    sub,
    className,
}: {
    data: MatchingQuestion;
    questionKey: number;
    sub?: string;
    className?: string;
}) => {
    useStore(triggerLocalRefresh);
    const $customInitPref = useStore(customInitPreference);
    const [pendingCustomType, setPendingCustomType] = React.useState<
        "custom-zone" | "custom-points" | null
    >(null);
    const update = (patch: Record<string, unknown>) =>
        updateQuestionData(questionKey, patch);
    const question = { id: "matching", key: questionKey, data } as const;
    const category = findCategory("matching", data.type);

    const startCustom = (
        type: "custom-zone" | "custom-points",
        prefill: boolean,
    ) => {
        const source: any = data;
        // The category should be defined such that no error is thrown if this is a zone question.
        const cat = source.cat ?? { adminLevel: 3 };
        const blank = () => {
            toast.info(
                type === "custom-zone"
                    ? "Please draw the zone on the map."
                    : "Please draw the points on the map.",
            );
            return type === "custom-zone" ? undefined : [];
        };

        if (!prefill) {
            cancelPrefill(questionKey);
            update({ type, cat, geo: blank() });
            return;
        }

        runPrefill(questionKey, async () => {
            if (type === "custom-zone") {
                const boundary = await determineMatchingBoundary(source);
                return { type, cat, geo: boundary || undefined };
            }

            const places =
                source.type === "airport" ||
                source.type === "major-city" ||
                source.type.endsWith("-full")
                    ? await findMatchingPlaces(source)
                    : blank();
            return { type, cat, geo: places };
        });
    };

    const setCategory = (value: string) => {
        rememberCategory("matching", value);
        if (value === data.type) return;
        if (value === "custom-zone" || value === "custom-points") {
            if ($customInitPref === "ask") {
                setPendingCustomType(value);
                return;
            }
            startCustom(value, $customInitPref === "prefill");
            return;
        }

        cancelPrefill(questionKey);
        update({
            type: value,
            // The category should be defined such that no error is thrown if this is a zone question.
            cat: (data as any).cat ?? { adminLevel: 3 },
            ...(value === "same-length-station" && {
                lengthComparison: "same",
                same: true,
            }),
        });
    };

    return (
        <QuestionCard
            questionKey={questionKey}
            type="matching"
            color={data.color}
            pickers={[
                {
                    icon: <PlaceIcon value={data.type} />,
                    label:
                        data.type === "zone"
                            ? `Same zone, level ${data.cat.adminLevel}`
                            : category.line,
                    content: (close) => (
                        <CategoryGrid
                            kind="matching"
                            value={data.type}
                            onPick={(value) => {
                                close();
                                setCategory(value);
                            }}
                        />
                    ),
                },
            ]}
            pin={data.type === "custom-zone" ? undefined : data}
            answer={answerText(question)}
            sub={sub}
            className={className}
            locked={!data.drag}
            setLocked={(locked) => update({ drag: !locked })}
            hidden={data.hidden}
            setHidden={(hidden) => update({ hidden })}
            location={
                data.type !== "custom-zone" && (
                    <LatitudeLongitude
                        latitude={data.lat}
                        longitude={data.lng}
                        onChange={(lat, lng) =>
                            update({
                                ...(lat !== null && { lat }),
                                ...(lng !== null && { lng }),
                            })
                        }
                        disabled={!data.drag}
                    />
                )
            }
        >
            <CustomInitDialog
                open={pendingCustomType !== null}
                onOpenChange={(open) => {
                    if (!open) setPendingCustomType(null);
                }}
                onBlank={() => {
                    if (!pendingCustomType) return;
                    setPendingCustomType(null);
                    startCustom(pendingCustomType, false);
                }}
                onPrefill={() => {
                    if (!pendingCustomType) return;
                    setPendingCustomType(null);
                    startCustom(pendingCustomType, true);
                }}
            />
            <PrefillStatus questionKey={questionKey} />
            {(data.type === "zone" || data.type === "letter-zone") && (
                <ZoneLevel
                    level={data.cat.adminLevel}
                    onChange={(adminLevel) =>
                        update({ cat: { ...data.cat, adminLevel } })
                    }
                    disabled={!data.drag}
                />
            )}
            <ReferenceLine question={question} label={referenceLabel(data)} />
            {(data.type === "custom-zone" || data.type === "custom-points") &&
                data.drag && (
                    <CustomControls
                        questionKey={questionKey}
                        data={data}
                        presetTypeHint={data.type}
                    />
                )}
            <Answers question={question} disabled={!data.drag} />
            {data.type === "same-train-line" && (
                <p className="text-xs text-muted-foreground">
                    Train line data may miss stations.
                </p>
            )}
        </QuestionCard>
    );
};
