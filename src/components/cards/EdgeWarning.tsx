import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import { TriangleAlert } from "@/components/icons";
import { trainStations } from "@/lib/context";
import { edgeWarning, findPinZone, type PinZone } from "@/maps/reference";
import type { Question } from "@/maps/schema";

import { useDisplayUnit } from "./shared";

/** Warns when a slightly different pin would mean different possible answers. */
export const EdgeWarning = ({
    question,
}: {
    question: Question & { id: "matching" | "tentacles" };
}) => {
    const unit = useDisplayUnit();
    const stations = useStore(trainStations).length;
    const data = question.data as any;
    const request = JSON.stringify([
        data.type,
        data.locationType,
        data.lat,
        data.lng,
        data.radius,
        data.unit,
        data.cat?.adminLevel,
        data.geo,
        data.places,
        stations,
    ]);
    const [edge, setEdge] = useState<{
        request: string;
        zone: PinZone | null;
    } | null>(null);

    // Only a warning: the rest of the card tells when loading fails
    useEffect(() => {
        const controller = new AbortController();
        findPinZone(question, { signal: controller.signal }).then(
            (zone) => {
                if (!controller.signal.aborted) setEdge({ request, zone });
            },
            (error) => {
                if (!controller.signal.aborted) console.log(error);
            },
        );
        return () => controller.abort();
    }, [request]);

    const warning =
        edge?.request === request && edge.zone && edgeWarning(edge.zone, unit);
    if (!warning) return null;
    return (
        <p
            className="flex items-start gap-1.5 text-[13px] font-semibold"
            role="status"
        >
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            {warning} Check the pin.
        </p>
    );
};
