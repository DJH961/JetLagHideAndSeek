import * as turf from "@turf/turf";

import { type RequestOptions, throwIfAborted } from "@/maps/api";
import { arcBuffer, modifyMapData } from "@/maps/geo-utils";
import type { RadiusQuestion } from "@/maps/schema";

export const adjustPerRadius = async (
    question: RadiusQuestion,
    mapData: any,
    options: RequestOptions = {},
) => {
    if (mapData === null) return;

    const point = turf.point([question.lng, question.lat]);
    const circle = await arcBuffer(
        turf.featureCollection([point]),
        question.radius,
        question.unit,
    );
    throwIfAborted(options.signal);

    return modifyMapData(mapData, circle, question.within);
};
