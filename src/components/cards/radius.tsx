import { useStore } from "@nanostores/react";

import { LatitudeLongitude } from "@/components/LatLngPicker";
import { triggerLocalRefresh, updateQuestionData } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { problemOf, stateOf, useAsked } from "@/lib/game/catalog";
import { houseRules, sizeNow } from "@/lib/game/ledger";
import { freeDistance, offeredDistances, subjectOf } from "@/lib/game/rules";
import type { RadiusQuestion } from "@/maps/schema";

import { answerText } from "./answerLabels";
import { Answers } from "./Answers";
import { QuestionCard } from "./base";
import { DistancePicker } from "./DistancePicker";
import { PinLine } from "./PinText";
import { useEdition } from "./shared";

export const RadiusQuestionComponent = ({
    data,
    questionKey,
    sub,
    className,
}: {
    data: RadiusQuestion;
    questionKey: number;
    sub?: string;
    className?: string;
}) => {
    useStore(triggerLocalRefresh);
    const chosen = useEdition();
    const game = useAsked();
    const size = useStore(sizeNow);
    const rules = useStore(houseRules);
    const update = (patch: Record<string, unknown>) =>
        updateQuestionData(questionKey, patch);
    const question = { id: "radius", key: questionKey, data } as const;
    const distance = { value: data.radius, unit: data.unit };

    return (
        <QuestionCard
            questionKey={questionKey}
            type="radius"
            pickers={[
                {
                    control: "radius",
                    label: `Within ${formatDistance(distance)}`,
                    content: (close) => (
                        <DistancePicker
                            label="Radar distance"
                            presets={offeredDistances(
                                "radius",
                                chosen,
                                size,
                                rules,
                            )}
                            free={freeDistance("radius", rules)}
                            problemFor={(wanted) =>
                                problemOf("radius", wanted, chosen)
                            }
                            current={distance}
                            stateFor={({ value, unit }) =>
                                stateOf(
                                    subjectOf({
                                        ...question,
                                        data: { ...data, radius: value, unit },
                                    }),
                                    game,
                                )
                            }
                            onPick={({ value, unit }) =>
                                update({ radius: value, unit })
                            }
                            onPreset={close}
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
            <Answers question={question} disabled={!data.drag} />
            <PinLine at={data} />
        </QuestionCard>
    );
};
