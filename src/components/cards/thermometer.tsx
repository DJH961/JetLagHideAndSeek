import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { useEffect, useState } from "react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { Check, Send, TriangleAlert } from "@/components/icons";
import { LatitudeLongitude } from "@/components/LatLngPicker";
import { aimOf, metersBetween, type Place } from "@/lib/aim";
import { triggerLocalRefresh, updateQuestionData } from "@/lib/context";
import { type Distance, formatDistance } from "@/lib/edition";
import { problemOf, stateOf, useAsked } from "@/lib/game/catalog";
import {
    houseRules,
    second,
    sizeNow,
    travels,
    waiting,
} from "@/lib/game/ledger";
import type { Travel } from "@/lib/game/model";
import { freeDistance, measure, offeredDistances } from "@/lib/game/rules";
import { hider } from "@/lib/hider";
import { numbers } from "@/lib/numbering";
import { heldPins, movingPin, pendingPosition } from "@/lib/pinMove";
import { locationState, stageOf } from "@/lib/share/gameRoom";
import { hasNoWay } from "@/lib/share/manualAnswers";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { arcDistance } from "@/maps/geo-utils";
import type { ThermometerQuestion, Units } from "@/maps/schema";

import { answerText } from "./answerLabels";
import { Answers } from "./Answers";
import { QuestionCard } from "./base";
import { DistancePicker } from "./DistancePicker";
import { PinText } from "./PinText";
import { useDisplayUnit, useEdition } from "./shared";
import {
    asDistance,
    cancelTravel,
    endOfTravel,
    metersShort,
    sendEnd,
    shareTravelled,
} from "./travel";

/**
 * The point `distance` from start towards the current end (else east).
 * `plain` measures as the two sends of a room do.
 */
const endAt = async (
    data: ThermometerQuestion,
    distance: Distance,
    plain: boolean,
) => {
    const start = [data.lngA, data.latA];
    const end = [data.lngB, data.latB];
    const bearing =
        start[0] === end[0] && start[1] === end[1]
            ? 90
            : turf.bearing(start, end);
    const move = (value: number) =>
        turf.destination(start, value, bearing, { units: distance.unit });
    const first = move(distance.value);
    if (plain) return first.geometry.coordinates;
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
    disabled,
    dim,
}: {
    left: [string, () => void];
    right: [string, () => void];
    /** Only the right one. */
    disabled?: boolean;
    /** Greyed out, though it can be tapped to learn why. */
    dim?: boolean;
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
            className={cn(
                dim
                    ? cn(actionClass, "border-dashed text-muted-foreground")
                    : primaryClass,
                HALF,
            )}
            disabled={disabled}
            onClick={right[1]}
        >
            {right[0] === "Send end" && (
                <Send aria-hidden className="size-4 shrink-0" />
            )}
            {right[0]}
        </button>
    </div>
);

/** Whether the place they want to go to is far enough, also while dragging. */
const Planned = ({
    questionKey,
    data,
    distance,
}: {
    questionKey: number;
    data: ThermometerQuestion;
    distance: Distance;
}) => {
    const moving = useStore(movingPin);
    const held = useStore(heldPins);
    const place = (pin: "A" | "B"): Place =>
        pendingPosition(questionKey, pin, moving, held) ?? {
            lat: data[`lat${pin}`],
            lng: data[`lng${pin}`],
        };
    const from = place("A");
    const aim = place("B");
    const short = metersShort({ from, distance }, aim);
    const Icon = short > 0 ? TriangleAlert : Check;
    return (
        <p className="flex items-center gap-1 px-2 pb-1.5 text-[13px] font-semibold tabular-nums">
            <Icon aria-hidden className="size-4 shrink-0" />
            <span className="min-w-0">
                {formatDistance(asDistance(metersBetween(from, aim), distance))}{" "}
                away, {short > 0 ? "probably too short" : "should be enough"}
            </span>
        </p>
    );
};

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
    const aim = aimOf(data);
    const show = (meters: number) =>
        formatDistance(asDistance(meters, travel.distance));

    return (
        <div className="flex flex-col gap-2">
            <p className="font-clock text-[28px] leading-tight">
                {formatDistance(gone)}
                <span className="font-sans text-[15px] font-semibold tracking-normal text-muted-foreground">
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
            {end.known && (
                <p className="text-[15px] font-semibold tabular-nums">
                    {short > 0 ? `${show(short)} to go` : "Far enough"}
                    {aim && (
                        <span className="font-normal text-muted-foreground">
                            , {show(metersBetween(end, aim))} to your aim
                        </span>
                    )}
                </p>
            )}
            <p className="text-[13px] text-muted-foreground">
                {end.live
                    ? "Ends where you are now."
                    : end.known
                      ? "Ends at the end pin. Set it where you are."
                      : "No location. Set the end pin where you are."}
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
                    <span className="min-w-0">
                        Too short by {show(short)}
                        <span className="block text-[13px] font-normal">
                            Hiders can reject it.
                        </span>
                    </span>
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
                    disabled={!end.known}
                    dim={short > 0}
                    left={["Cancel", () => setAsking("cancel")]}
                    right={[
                        short > 0 && end.known
                            ? "Too short to send"
                            : "Send end",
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
    /** The end was sent and put back in line: the whole question waits. */
    const endWaits = useStore(waiting).some(
        (w) => w.key === questionKey && w.first !== undefined,
    );
    /** A draft of the seekers in a room, which is sent in two steps. */
    const twoSteps =
        inRoom &&
        !isHider &&
        !endWaits &&
        !!number &&
        stageOf(question) === "draft";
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

    // Under way the end follows them
    useStore(locationState);
    const now = running ? endOfTravel(data) : null;
    const live = now?.live ? now : null;

    const wanted = twoSteps ? (data.distance ?? null) : distance;

    const place = (end: "A" | "B") =>
        end === "B" && live
            ? live
            : { lat: data[`lat${end}`], lng: data[`lng${end}`] };

    const half = (end: "A" | "B") => (
        <LatitudeLongitude
            banded
            // The same sign as on the pin; where they are is below
            label={`${number ? `${number}${end} ` : ""}${end === "A" ? "Start" : twoSteps && !running ? "Aim" : "End"}`}
            latitude={place(end).lat}
            longitude={place(end).lng}
            onChange={(lat, lng) =>
                update({
                    ...(lat !== null && { [`lat${end}`]: lat }),
                    ...(lng !== null && { [`lng${end}`]: lng }),
                    // Without a room the pins say how far it was
                    ...(!inRoom && { distance: undefined }),
                })
            }
            disabled={!data.drag || (running ? end === "A" : data.pinLocked)}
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
                                        twoSteps,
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
                twoSteps && !running ? (
                    <>
                        <p className="px-2 pb-1 text-[13px] font-semibold">
                            Send this first
                        </p>
                        {half("A")}
                        <div className="mx-2 mt-3 overflow-hidden rounded-md border border-dashed border-current">
                            <p className="px-2 py-1 text-[13px]">
                                Just a plan, only for you
                            </p>
                            {half("B")}
                            {wanted && (
                                <div className="pt-1.5">
                                    <Planned
                                        questionKey={questionKey}
                                        data={data}
                                        distance={wanted}
                                    />
                                </div>
                            )}
                        </div>
                    </>
                ) : (
                    <>
                        {half("A")}
                        {half("B")}
                    </>
                )
            }
        >
            {/* Before the end is sent, only by the aim */}
            {(!twoSteps || !hasNoWay(question)) && (
                <Answers question={question} disabled={!data.drag} />
            )}
            <p className="flex flex-wrap gap-x-3 text-xs">
                <PinText at={place("A")} label="Start" />
                <PinText
                    at={place("B")}
                    label={twoSteps && !running ? "Aim" : "End"}
                />
            </p>
        </QuestionCard>
    );
};
