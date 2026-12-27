import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import * as L from "leaflet";
import { Fragment, useEffect, useMemo, useRef } from "react";
import { Circle, Marker, Polyline, useMap } from "react-leaflet";

import { answerPreviews } from "@/lib/answerPreviews";
import {
    colorblindMode,
    focusedQuestion,
    showQuestion,
} from "@/lib/appearance";
import { questions, triggerLocalRefresh } from "@/lib/context";
import { sentReplies, travels } from "@/lib/game/ledger";
import { mapPick } from "@/lib/mapOverlays";
import { numbers } from "@/lib/numbering";
import {
    dragPin,
    endPinMove,
    heldPins,
    holdPinMove,
    movingPin,
    pendingPosition,
    releasePinMove,
    startPinMove,
} from "@/lib/pinMove";
import { type PinColor, pinStyle, QUESTION_LABELS } from "@/lib/questionStyle";
import type { Question } from "@/maps/schema";

import { DARK_INK, pinIcon } from "./map/pinIcon";

const QuestionPin = ({
    question,
    number,
    latitude,
    longitude,
    color,
    pin,
    fixed,
}: {
    question: Question;
    number: number;
    latitude: number;
    longitude: number;
    color: PinColor;
    pin?: "A" | "B";
    /** Such as the start of a thermometer which was already sent. */
    fixed?: boolean;
}) => {
    const $colorblind = useStore(colorblindMode);
    const focused = useStore(focusedQuestion) === question.key;
    const locked = fixed || !question.data.drag;
    const style = pinStyle(color, $colorblind);
    const label = `${number}${pin ?? ""}`;
    // Stable identities, so an unrelated render never interrupts a drag.
    const position = useMemo<[number, number]>(
        () => [latitude, longitude],
        [latitude, longitude],
    );
    const icon = useMemo(
        () =>
            pinIcon({
                fill: style.fill,
                ink: style.ink,
                pattern: style.pattern,
                label,
                type: question.id,
                locked,
                focused,
            }),
        [
            style.fill,
            style.ink,
            style.pattern,
            label,
            question.id,
            locked,
            focused,
        ],
    );
    const dragging = useRef(false);
    const marker = useRef<L.Marker>(null);
    // A finger on a waiting pin must not see it written under its hands
    useEffect(() => {
        const element = marker.current?.getElement();
        if (!element) return;
        const release = () => {
            window.removeEventListener("pointerup", release);
            window.removeEventListener("pointercancel", release);
            releasePinMove();
        };
        const hold = () => {
            if (!holdPinMove(question.key, pin)) return;
            window.addEventListener("pointerup", release);
            window.addEventListener("pointercancel", release);
        };
        element.addEventListener("pointerdown", hold);
        return () => element.removeEventListener("pointerdown", hold);
    }, [locked, question.key, pin]);
    const spot = (target: L.Marker) => target.getLatLng().wrap();
    const name = `Question ${label}, ${QUESTION_LABELS[question.id]}${locked ? ", locked" : ""}`;

    return (
        <Marker
            // Leaflet reads `draggable` reliably only when the marker is made
            key={String(locked)}
            ref={marker}
            position={position}
            icon={icon}
            draggable={!locked}
            title={name}
            alt={name}
            zIndexOffset={focused ? 2000 : 1000}
            eventHandlers={{
                dragstart: (e) => {
                    dragging.current = true;
                    const { lat, lng } = spot(e.target);
                    startPinMove(
                        { key: question.key, pin, lat, lng },
                        e.target.getElement(),
                    );
                },
                drag: (e) => {
                    const { lat, lng } = spot(e.target as L.Marker);
                    dragPin(lat, lng);
                },
                dragend: (e) => {
                    const { lat, lng } = spot(e.target);
                    endPinMove(lat, lng);
                    setTimeout(() => (dragging.current = false), 100);
                },
                click: () => {
                    if (!dragging.current && !mapPick.get().pick) {
                        showQuestion(question.key, "questions");
                    }
                },
            }}
        />
    );
};

const ThermometerLink = ({
    from,
    to,
}: {
    from: [number, number];
    to: [number, number];
}) => {
    const map = useMap();
    const a = map.project(from, 12);
    const b = map.project(to, 12);
    const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    const middle = map.unproject(a.add(b).divideBy(2), 12);
    const arrow = L.divIcon({
        className: "jl-arrow",
        iconSize: [20, 20],
        html: `<svg width="20" height="20" viewBox="0 0 20 20" style="transform:rotate(${angle}deg)"><path d="M4 3l13 7-13 7 3-7Z" fill="${DARK_INK}" stroke="#fff" stroke-width="1.5"/></svg>`,
    });

    return (
        <Fragment>
            <Polyline
                positions={[from, to]}
                pathOptions={{ color: "#fff", weight: 5, opacity: 0.9 }}
                interactive={false}
            />
            <Polyline
                positions={[from, to]}
                pathOptions={{ color: DARK_INK, weight: 2, dashArray: "6 6" }}
                interactive={false}
            />
            <Marker position={middle} icon={arrow} interactive={false} />
        </Fragment>
    );
};

/** How far the question of the moving pin reaches, following the finger. */
const Reach = ({
    question,
    center,
}: {
    question: Question;
    center: [number, number];
}) => {
    if (question.id !== "radius" && question.id !== "tentacles") return null;
    const metres = turf.convertLength(
        question.data.radius,
        question.data.unit,
        "meters",
    );
    return (
        <Fragment>
            <Circle
                center={center}
                radius={metres}
                pathOptions={{ color: "#fff", weight: 5, fill: false }}
                interactive={false}
            />
            <Circle
                center={center}
                radius={metres}
                pathOptions={{
                    color: DARK_INK,
                    weight: 2,
                    dashArray: "6 6",
                    fill: false,
                }}
                interactive={false}
            />
        </Fragment>
    );
};

export const DraggableMarkers = () => {
    useStore(triggerLocalRefresh);
    const $questions = useStore(questions);
    const $numbers = useStore(numbers);
    const moving = useStore(movingPin);
    const held = useStore(heldPins);
    const previews = useStore(answerPreviews);
    const started = useStore(travels);
    const sent = useStore(sentReplies);
    /** Randomized and replaced: the drawn one carries the number now. */
    const replaced = ({ key }: Question) =>
        sent.some((r) => r.key === key && r.outcome === "randomize") &&
        $questions.some(
            (q) => q.key !== key && $numbers.get(q.key) === $numbers.get(key),
        );
    /** The circle stays until the real areas take its place. */
    const isComing = ({ key, data }: Question) => {
        const preview = previews[key];
        return (
            data.answered === false &&
            (preview?.state === "loading" ||
                (preview?.state === "ready" && !!preview.updating))
        );
    };
    /** Where a pin is shown: where it was dropped, even before it is saved. */
    const shown = (
        key: number,
        pin: "A" | "B" | undefined,
        lat: number,
        lng: number,
    ): [number, number] => {
        const pending = pendingPosition(key, pin, moving, held);
        return pending ? [pending.lat, pending.lng] : [lat, lng];
    };

    return (
        <Fragment>
            {$questions.map((question) => {
                if (
                    !question.data ||
                    question.data.hidden ||
                    question.data.pinHidden ||
                    replaced(question)
                )
                    return null;
                if (
                    question.id === "matching" &&
                    question.data.type === "custom-zone"
                )
                    return null;

                if (question.id !== "thermometer") {
                    const at = shown(
                        question.key,
                        undefined,
                        question.data.lat,
                        question.data.lng,
                    );
                    return (
                        <Fragment key={question.key}>
                            {(pendingPosition(
                                question.key,
                                undefined,
                                moving,
                                held,
                            ) ||
                                isComing(question)) && (
                                <Reach question={question} center={at} />
                            )}
                            <QuestionPin
                                question={question}
                                number={$numbers.get(question.key) ?? 0}
                                color={question.data.color}
                                latitude={at[0]}
                                longitude={at[1]}
                            />
                        </Fragment>
                    );
                }
                const { data, key } = question;
                const from = shown(key, "A", data.latA, data.lngA);
                const to = shown(key, "B", data.latB, data.lngB);
                return (
                    <Fragment key={key}>
                        <ThermometerLink from={from} to={to} />
                        <QuestionPin
                            question={question}
                            number={$numbers.get(key) ?? 0}
                            color={data.colorA}
                            pin="A"
                            fixed={started.some((x) => x.key === key)}
                            latitude={from[0]}
                            longitude={from[1]}
                        />
                        <QuestionPin
                            question={question}
                            number={$numbers.get(key) ?? 0}
                            color={data.colorB}
                            pin="B"
                            latitude={to[0]}
                            longitude={to[1]}
                        />
                    </Fragment>
                );
            })}
        </Fragment>
    );
};
