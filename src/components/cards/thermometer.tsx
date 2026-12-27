import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { useEffect, useState } from "react";

import { LatitudeLongitude } from "@/components/LatLngPicker";
import { triggerLocalRefresh, updateQuestionData } from "@/lib/context";
import { type Distance, formatDistance } from "@/lib/edition";
import { catalog, stateOf, useAsked } from "@/lib/game/catalog";
import { sizeNow } from "@/lib/game/ledger";
import { thermometerDistances } from "@/lib/game/rules";
import { arcDistance } from "@/maps/geo-utils";
import type { ThermometerQuestion, Units } from "@/maps/schema";

import { answerText } from "./answerLabels";
import { Answers } from "./Answers";
import { QuestionCard } from "./base";
import { DistancePicker } from "./DistancePicker";
import { useDisplayUnit, useEdition } from "./shared";

/** The point `distance` from start towards the current end (else east). */
const endAt = async (data: ThermometerQuestion, distance: Distance) => {
    const start = [data.lngA, data.latA];
    const end = [data.lngB, data.latB];
    const bearing =
        start[0] === end[0] && start[1] === end[1]
            ? 90
            : turf.bearing(start, end);
    const move = (value: number) =>
        turf.destination(start, value, bearing, { units: distance.unit });
    const first = move(distance.value);
    // Corrected once, so that the shown distance matches what was chosen
    const measured = await arcDistance(turf.point(start), first, distance.unit);
    return (measured > 0 ? move(distance.value ** 2 / measured) : first)
        .geometry.coordinates;
};

export const ThermometerQuestionComponent = ({
    data,
    questionKey,
    sub,
    className,
}: {
    data: ThermometerQuestion;
    questionKey: number;
    sub?: string;
    className?: string;
}) => {
    useStore(triggerLocalRefresh);
    const chosen = useEdition();
    const game = useAsked();
    const size = useStore(sizeNow);
    const cards = catalog(chosen, "large").filter(
        (x) => x.type === "thermometer",
    );
    const displayUnit = useDisplayUnit();
    const [pickedUnit, setUnit] = useState<Units | null>(null);
    const unit = pickedUnit ?? displayUnit;
    const update = (patch: Record<string, unknown>) =>
        updateQuestionData(questionKey, patch);
    const question = { id: "thermometer", key: questionKey, data } as const;

    const [distance, setDistance] = useState<Distance | null>(null);
    useEffect(() => {
        let cancelled = false;
        arcDistance(
            turf.point([data.lngA, data.latA]),
            turf.point([data.lngB, data.latB]),
            unit,
        ).then((value) => {
            if (!cancelled) setDistance({ value, unit });
        });
        return () => {
            cancelled = true;
        };
    }, [data.latA, data.lngA, data.latB, data.lngB, unit]);

    const half = (end: "A" | "B") => (
        <LatitudeLongitude
            banded
            label={end === "A" ? "Start" : "End"}
            colorName={data[`color${end}`]}
            latitude={data[`lat${end}`]}
            longitude={data[`lng${end}`]}
            onChange={(lat, lng) =>
                update({
                    ...(lat !== null && { [`lat${end}`]: lat }),
                    ...(lng !== null && { [`lng${end}`]: lng }),
                })
            }
            disabled={!data.drag}
        />
    );

    return (
        <QuestionCard
            questionKey={questionKey}
            type="thermometer"
            pickers={[
                {
                    label: distance
                        ? `${formatDistance(distance)} from start to end`
                        : "Measuring distance…",
                    content: (close) => (
                        <div className="flex flex-col gap-1 text-foreground">
                            <p className="text-[13px] text-muted-foreground">
                                Move the end to this distance
                            </p>
                            <DistancePicker
                                label="Thermometer distance"
                                presets={thermometerDistances(chosen, size)}
                                current={distance}
                                stateFor={(preset) =>
                                    stateOf(
                                        cards.find(
                                            (x) =>
                                                x.distance?.value ===
                                                preset.value,
                                        )!.subject,
                                        game,
                                    )
                                }
                                onUnit={setUnit}
                                onPreset={close}
                                onPick={async (next) => {
                                    if (!(next.value > 0)) return;
                                    const [lngB, latB] = await endAt(
                                        data,
                                        next,
                                    );
                                    update({ latB, lngB });
                                }}
                            />
                        </div>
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
                <>
                    {half("A")}
                    {half("B")}
                </>
            }
        >
            <Answers question={question} disabled={!data.drag} />
        </QuestionCard>
    );
};
