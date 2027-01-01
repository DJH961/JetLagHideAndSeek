import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { useEffect, useState } from "react";

import { trainStations } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { mapsPointUrl } from "@/lib/googleMaps";
import { hasPin } from "@/maps/customZones";
import { findReference, type Reference } from "@/maps/reference";
import type { Question } from "@/maps/schema";

import { EdgeWarning } from "./EdgeWarning";
import { PinLine, PinText } from "./PinText";
import { BUTTON, useDisplayUnit } from "./shared";

type Result =
    | { request: string; reference: Reference | null }
    | { request: string; failed: true };

/** What the seekers are compared with, following the pin. */
export const ReferenceLine = ({
    question,
    label,
}: {
    question: Question & { id: "matching" | "measuring" };
    /** Such as "Seekers' nearest library". */
    label: string;
}) => {
    const unit = useDisplayUnit();
    const stations = useStore(trainStations).length;
    const data = question.data as any;
    const request = JSON.stringify([
        data.type,
        data.local,
        data.lat,
        data.lng,
        data.cat?.adminLevel,
        data.geo,
        stations,
    ]);
    const [attempt, setAttempt] = useState(0);
    const [result, setResult] = useState<Result | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        setResult(null);
        findReference(question, { signal: controller.signal }).then(
            (reference) => {
                if (!controller.signal.aborted) {
                    setResult({ request, reference });
                }
            },
            (error) => {
                if (controller.signal.aborted) return;
                console.log(error);
                setResult({ request, failed: true });
            },
        );
        return () => controller.abort();
    }, [request, attempt]);

    // A single drawn zone has none
    const pinned = hasPin(question);
    const current = result?.request === request ? result : null;

    if (current && "failed" in current) {
        return (
            <>
                <div
                    className="flex flex-wrap items-center gap-2 text-[13px]"
                    role="status"
                >
                    <span className="min-w-0 flex-1 text-destructive">
                        Could not load the{" "}
                        {label.replace("Seekers' ", "seekers' ")}. Check your
                        connection.
                    </span>
                    <button
                        type="button"
                        className={BUTTON}
                        onClick={() => setAttempt((x) => x + 1)}
                    >
                        Retry
                    </button>
                </div>
                {pinned && <PinLine at={data} />}
            </>
        );
    }

    const reference = current?.reference;

    const line = (
        <p className="break-words text-[13px]" role="status">
            <span className="text-muted-foreground">{label}: </span>
            {!current ? (
                <span className="text-muted-foreground">Loading…</span>
            ) : !reference ? (
                "none found"
            ) : (
                <>
                    {reference.point ? (
                        <a
                            href={mapsPointUrl(reference.point)}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`${reference.name}: open in Google Maps`}
                            className="font-semibold underline underline-offset-2"
                        >
                            {reference.name}
                        </a>
                    ) : (
                        <span className="font-semibold">{reference.name}</span>
                    )}
                    {reference.distance !== null && (
                        <span className="tabular-nums">
                            ,{" "}
                            <span className="whitespace-nowrap">
                                {formatDistance({
                                    value: turf.convertLength(
                                        reference.distance,
                                        "meters",
                                        unit,
                                    ),
                                    unit,
                                })}
                            </span>
                        </span>
                    )}
                </>
            )}
            {pinned && (
                <>
                    {" · "}
                    <PinText at={data} />
                </>
            )}
        </p>
    );

    if (question.id !== "matching") return line;
    return (
        <div className="flex flex-col gap-1">
            {line}
            <EdgeWarning question={question as Question & { id: "matching" }} />
        </div>
    );
};
