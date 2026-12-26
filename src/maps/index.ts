import type { Feature, FeatureCollection } from "geojson";

import { type RequestOptions, throwIfAborted } from "./api";
import { combineAreas, computeQuestionArea } from "./engine";
import {
    hiderifyMatching,
    matchingPlanningPolygon,
} from "./questions/matching";
import {
    hiderifyMeasuring,
    measuringPlanningPolygon,
} from "./questions/measuring";
import { hiderifyRadius, radiusPlanningPolygon } from "./questions/radius";
import {
    hiderifyTentacles,
    tentaclesPlanningPolygon,
} from "./questions/tentacles";
import {
    hiderifyThermometer,
    thermometerPlanningPolygon,
} from "./questions/thermometer";
import type { Question, Questions } from "./schema";

export { adjustMapGeoDataForQuestion } from "./engine";
export * from "./geo-utils";

export const hiderifyQuestion = async (
    question: Question,
    options: RequestOptions = {},
) => {
    throwIfAborted(options.signal);
    if (question.data.drag) {
        switch (question.id) {
            case "radius":
                question.data = await hiderifyRadius(question.data);
                break;
            case "thermometer":
                question.data = await hiderifyThermometer(question.data);
                break;
            case "tentacles":
                question.data = await hiderifyTentacles(question.data, options);
                break;
            case "matching":
                question.data = await hiderifyMatching(question.data, options);
                break;
            case "measuring":
                question.data = await hiderifyMeasuring(question.data, options);
                break;
        }
    }

    return question;
};

export const determinePlanningPolygon = async (
    question: Question,
    planningModeEnabled: boolean,
    options: RequestOptions = {},
) => {
    throwIfAborted(options.signal);
    if (planningModeEnabled && question.data.drag && !question.data.hidden) {
        switch (question.id) {
            case "radius":
                return radiusPlanningPolygon(question.data);
            case "thermometer":
                return thermometerPlanningPolygon(question.data);
            case "tentacles":
                return tentaclesPlanningPolygon(question.data, options);
            case "matching":
                return matchingPlanningPolygon(question.data, options);
            case "measuring":
                return measuringPlanningPolygon(question.data, options);
        }
    }
};

export async function applyQuestionsToMapGeoData(
    questions: Questions,
    mapGeoData: any,
    planningModeEnabled: boolean,
    planningModeCallback?: (
        polygon: FeatureCollection | Feature,
        question: any,
    ) => void,
    options: RequestOptions = {},
): Promise<any> {
    const base =
        mapGeoData.type === "FeatureCollection"
            ? mapGeoData
            : { type: "FeatureCollection", features: [mapGeoData] };
    const areas = [];

    for (const question of questions) {
        if (planningModeCallback) {
            const planningPolygon = await determinePlanningPolygon(
                question,
                planningModeEnabled,
                options,
            );
            if (planningPolygon) {
                planningModeCallback(planningPolygon, question);
            }
        }
        if (
            question.data.hidden ||
            (planningModeEnabled && question.data.drag)
        ) {
            continue;
        }

        areas.push(await computeQuestionArea(question, base, options.signal));
    }

    if (areas.length === 0) return base;

    const area = combineAreas(base, areas);
    return { type: "FeatureCollection", features: area ? [area] : [] };
}
