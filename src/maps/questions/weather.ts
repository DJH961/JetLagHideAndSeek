import { modifyMapData } from "@/maps/geo-utils";
import type { WeatherQuestion } from "@/maps/schema";
import { isWhole, weatherRegion } from "@/maps/weather";

export const adjustPerWeather = (question: WeatherQuestion, mapData: any) => {
    if (mapData === null) return;
    const { field, metric, higher } = question;
    // Without a weather map nobody can tell, so nothing is ruled out
    if (!field || !isWhole(field)) return mapData;
    const region = weatherRegion(metric, field, question, higher);
    return region && modifyMapData(mapData, region, true);
};
