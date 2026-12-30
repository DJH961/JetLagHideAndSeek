import { mapGeoJSON } from "@/lib/context";
import type { RequestOptions } from "@/maps/api";
import { fetchCoastline, findPlacesSpecificInZone } from "@/maps/api/overpass";
import { QuestionSpecificLocation } from "@/maps/api/types";
import { canBeNone } from "@/maps/none";
import type { Question } from "@/maps/schema";

import { determineMatchingBoundary } from "./matching";
import { coastNear, determineMeasuringBoundary } from "./measuring";

/** Whether the game area has none. Rejects when that cannot be loaded. */
export const hasNone = async (
    question: Question,
    options: RequestOptions = {},
): Promise<boolean> => {
    if (!canBeNone(question)) return false;
    if (question.id === "matching") {
        return (
            (await determineMatchingBoundary(question.data, options)) === false
        );
    }
    if (question.id !== "measuring") return false;
    const { type } = question.data;
    if (type === "mcdonalds" || type === "seven11") {
        const { features } = await findPlacesSpecificInZone(
            type === "mcdonalds"
                ? QuestionSpecificLocation.McDonalds
                : QuestionSpecificLocation.Seven11,
            options,
        );
        return features.length === 0;
    }
    if (type === "coastline") {
        const area = mapGeoJSON.get();
        return !!area && !coastNear(await fetchCoastline(options), area).length;
    }
    return (
        (await determineMeasuringBoundary(
            structuredClone(question.data),
            options,
        )) === false
    );
};
