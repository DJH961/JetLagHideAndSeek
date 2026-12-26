import { useStore } from "@nanostores/react";
import * as L from "leaflet";
import { Fragment, useMemo, useRef } from "react";
import { Marker, Polyline, useMap } from "react-leaflet";

import {
    colorblindMode,
    focusedQuestion,
    showQuestion,
} from "@/lib/appearance";
import {
    questions,
    triggerLocalRefresh,
    updateQuestionData,
} from "@/lib/context";
import { mapPick } from "@/lib/mapOverlays";
import {
    type PinColor,
    pinStyle,
    QUESTION_LABELS,
    questionNumber,
} from "@/lib/questionStyle";
import type { Question } from "@/maps/schema";

import { DARK_INK, pinIcon } from "./map/pinIcon";

const QuestionPin = ({
    question,
    latitude,
    longitude,
    color,
    suffix = "",
    latField = "lat",
    lngField = "lng",
}: {
    question: Question;
    latitude: number;
    longitude: number;
    color: PinColor;
    suffix?: string;
    latField?: string;
    lngField?: string;
}) => {
    const $colorblind = useStore(colorblindMode);
    const focused = useStore(focusedQuestion) === question.key;
    const number = questionNumber(questions.get(), question.key);
    const locked = !question.data.drag;
    const style = pinStyle(color, $colorblind);
    const label = `${number}${suffix}`;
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
    const name = `Question ${label}, ${QUESTION_LABELS[question.id]}${locked ? ", locked" : ""}`;

    return (
        <Marker
            // Leaflet reads `draggable` reliably only when the marker is made
            key={String(locked)}
            position={position}
            icon={icon}
            draggable={!locked}
            title={name}
            alt={name}
            zIndexOffset={focused ? 2000 : 1000}
            eventHandlers={{
                dragstart: () => {
                    dragging.current = true;
                },
                dragend: (e) => {
                    const { lat, lng } = e.target.getLatLng().wrap();
                    updateQuestionData(question.key, {
                        [latField]: lat,
                        [lngField]: lng,
                    });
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

export const DraggableMarkers = () => {
    useStore(triggerLocalRefresh);
    const $questions = useStore(questions);

    return (
        <Fragment>
            {$questions.map((question) => {
                if (!question.data || question.data.hidden) return null;
                if (
                    question.id === "matching" &&
                    question.data.type === "custom-zone"
                )
                    return null;

                if (question.id !== "thermometer") {
                    return (
                        <QuestionPin
                            key={question.key}
                            question={question}
                            color={question.data.color}
                            latitude={question.data.lat}
                            longitude={question.data.lng}
                        />
                    );
                }
                const { data } = question;
                return (
                    <Fragment key={question.key}>
                        <ThermometerLink
                            from={[data.latA, data.lngA]}
                            to={[data.latB, data.lngB]}
                        />
                        <QuestionPin
                            question={question}
                            color={data.colorA}
                            suffix="A"
                            latField="latA"
                            lngField="lngA"
                            latitude={data.latA}
                            longitude={data.lngA}
                        />
                        <QuestionPin
                            question={question}
                            color={data.colorB}
                            suffix="B"
                            latField="latB"
                            lngField="lngB"
                            latitude={data.latB}
                            longitude={data.lngB}
                        />
                    </Fragment>
                );
            })}
        </Fragment>
    );
};
