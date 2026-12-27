import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { LatitudeLongitude } from "@/components/LatLngPicker";
import { triggerLocalRefresh, updateQuestionData } from "@/lib/context";
import { type Distance, formatDistance } from "@/lib/edition";
import { problemOf, stateOf, useAsked } from "@/lib/game/catalog";
import { houseRules, second, sizeNow, travels } from "@/lib/game/ledger";
import type { Travel } from "@/lib/game/model";
import { freeDistance, measure, offeredDistances } from "@/lib/game/rules";
import { hider } from "@/lib/hider";
import { numbers } from "@/lib/numbering";
import { stageOf } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { arcDistance } from "@/maps/geo-utils";
import type { ThermometerQuestion, Units } from "@/maps/schema";

import { answerText } from "./answerLabels";
import { Answers } from "./Answers";
import { QuestionCard } from "./base";
import { DistancePicker } from "./DistancePicker";
import { useDisplayUnit, useEdition } from "./shared";
import {
    asDistance,
    cancelTravel,
    endOfTravel,
    metersBetween,
    metersShort,
    sendEnd,
    shareTravelled,
} from "./travel";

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

const HALF = "min-w-0 flex-1";

/** Two buttons beside each other; the safe one on the right. */
const Pair = ({
    left,
    right,
}: {
    left: [string, () => void];
    right: [string, () => void];
}) => (
    <div className="flex gap-2">
        <button
            type="button"
            className={cn(actionClass, HALF)}
            onClick={left[1]}
        >
            {left[0]}
        </button>
        <button
            type="button"
            className={cn(primaryClass, HALF)}
            onClick={right[1]}
        >
            {right[0]}
        </button>
    </div>
);

/** How far the seekers got, and the second send. */
const Travelling = ({
    travel,
    data,
}: {
    travel: Travel;
    data: ThermometerQuestion;
}) => {
    useStore(second);
    const [asking, setAsking] = useState<"short" | "cancel" | null>(null);
    const end = endOfTravel(data);
    const short = metersShort(travel, end);
    const gone = asDistance(metersBetween(travel.from, end), travel.distance);

    return (
        <div className="flex flex-col gap-2">
            <p className="text-2xl font-bold tabular-nums leading-tight">
                {formatDistance(gone)}
                <span className="text-[15px] font-semibold text-muted-foreground">
                    {" "}
                    of {formatDistance(travel.distance)}
                </span>
            </p>
            <div aria-hidden className="h-2 rounded-full bg-muted">
                <div
                    className="h-2 rounded-full bg-primary"
                    style={{
                        width: `${shareTravelled(travel, end) * 100}%`,
                    }}
                />
            </div>
            <p className="text-[13px] text-muted-foreground">
                {end.live
                    ? "Ends where you are now."
                    : "Ends at the end pin. Set it where you are."}
            </p>
            {asking === "short" && short > 0 && (
                <p
                    role="alert"
                    className="flex items-center gap-2 text-[17px] font-bold"
                >
                    <TriangleAlert
                        aria-hidden
                        className="size-6 shrink-0 text-destructive"
                    />
                    {formatDistance(asDistance(short, travel.distance))} short
                </p>
            )}
            {asking === "cancel" ? (
                <Pair
                    left={["Cancel the start", () => cancelTravel(travel.key)]}
                    right={["Keep going", () => setAsking(null)]}
                />
            ) : asking === "short" && short > 0 ? (
                // "Keep going" is where the thumb just was
                <Pair
                    left={["Send anyway", () => sendEnd(travel.key)]}
                    right={["Keep going", () => setAsking(null)]}
                />
            ) : (
                <Pair
                    left={["Cancel", () => setAsking("cancel")]}
                    right={[
                        "Send end",
                        () =>
                            short > 0
                                ? setAsking("short")
                                : sendEnd(travel.key),
                    ]}
                />
            )}
        </div>
    );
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
    const rules = useStore(houseRules);
    const inRoom = !!useStore(room);
    const isHider = useStore(hider).enabled;
    const number = useStore(numbers).get(questionKey);
    const travel = useStore(travels).find((t) => t.key === questionKey);
    const displayUnit = useDisplayUnit();
    const [pickedUnit, setUnit] = useState<Units | null>(null);
    const unit = pickedUnit ?? displayUnit;
    const update = (patch: Record<string, unknown>) =>
        updateQuestionData(questionKey, patch);
    const question = { id: "thermometer", key: questionKey, data } as const;
    const presets = offeredDistances("thermometer", chosen, size, rules);
    /** A draft of the seekers in a room, which is sent in two steps. */
    const twoSteps =
        inRoom && !isHider && !!number && stageOf(question) === "draft";
    const running = twoSteps ? travel : undefined;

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

    // The start needs a chosen distance, also for drafts made without one
    useEffect(() => {
        if (twoSteps && !travel && !data.distance && presets.length) {
            update({ distance: presets[0] });
        }
    }, [twoSteps, travel, data.distance]);

    // A sent start cannot be moved, also not on the map
    useEffect(() => {
        if (!running) return;
        const { lat, lng } = running.from;
        if (data.latA !== lat || data.lngA !== lng) {
            update({ latA: lat, lngA: lng });
        }
    }, [running, data.latA, data.lngA]);

    const wanted = twoSteps ? (data.distance ?? null) : distance;

    const half = (end: "A" | "B") => (
        <LatitudeLongitude
            banded
            // The same sign as on the pin
            label={`${number ? `${number}${end} ` : ""}${end === "A" ? "Start" : "End"}`}
            colorName={data[`color${end}`]}
            latitude={data[`lat${end}`]}
            longitude={data[`lng${end}`]}
            onChange={(lat, lng) =>
                update({
                    ...(lat !== null && { [`lat${end}`]: lat }),
                    ...(lng !== null && { [`lng${end}`]: lng }),
                    // Without a room the pins say how far it was
                    ...(!inRoom && { distance: undefined }),
                })
            }
            disabled={!data.drag || (end === "A" && !!running)}
        />
    );

    return (
        <QuestionCard
            questionKey={questionKey}
            type="thermometer"
            pickers={[
                {
                    label: twoSteps
                        ? wanted
                            ? `At least ${formatDistance(wanted)}`
                            : "Choose a distance"
                        : distance
                          ? `${formatDistance(distance)} from start to end`
                          : "Measuring distance…",
                    content: (close) => (
                        <div className="flex flex-col gap-1 text-foreground">
                            <p className="text-[13px] text-muted-foreground">
                                {twoSteps
                                    ? "How far you travel at least"
                                    : "Move the end to this distance"}
                            </p>
                            <DistancePicker
                                label="Thermometer distance"
                                presets={presets}
                                current={wanted}
                                free={freeDistance("thermometer", rules)}
                                problemFor={(next) =>
                                    problemOf("thermometer", next, chosen)
                                }
                                stateFor={(preset) =>
                                    stateOf(
                                        `thermometer:${measure(preset)}`,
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
                                    update({ latB, lngB, distance: next });
                                }}
                            />
                        </div>
                    ),
                },
            ]}
            answer={answerText(question)}
            sub={
                sub ??
                (!twoSteps && inRoom && data.distance
                    ? `Chosen ${formatDistance(data.distance)}`
                    : undefined)
            }
            className={className}
            locked={!data.drag}
            setLocked={(locked) => update({ drag: !locked })}
            hidden={data.hidden}
            setHidden={(hidden) => update({ hidden })}
            twoSteps={twoSteps}
            running={running && <Travelling travel={running} data={data} />}
            location={
                <>
                    {half("A")}
                    {(!twoSteps || running) && half("B")}
                </>
            }
        >
            {!twoSteps && <Answers question={question} disabled={!data.drag} />}
        </QuestionCard>
    );
};
