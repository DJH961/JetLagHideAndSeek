/** The zones players drew for "Same zone?", each a zone of its own. */
import * as turf from "@turf/turf";
import type { Feature, MultiPolygon, Polygon } from "geojson";

type Zone = Feature<Polygon | MultiPolygon>;

export const zonesOf = (geo: any): Zone[] => {
    if (!geo) return [];
    const list: any[] = Array.isArray(geo) ? geo : (geo.features ?? [geo]);
    return list
        .filter((x) => /Polygon/.test(x?.geometry?.type))
        .flatMap((x) =>
            // Drawn ones are kept together as one shape. A real zone, such as a
            // country with its islands, has properties of its own and stays whole
            x.properties?.collectedProperties ? turf.flatten(x).features : [x],
        );
};

/**
 * The zone the pin is in. A single one needs no pin, and with the pin outside
 * of all, all of them count as before.
 */
export const zoneOfPin = (geo: any, { lat, lng }: any) => {
    const zones = zonesOf(geo);
    return zones.length > 1
        ? (zones.find((x) => turf.booleanPointInPolygon([lng, lat], x)) ?? geo)
        : geo;
};

/** Only with several drawn zones does it matter where the seekers are. */
export const hasPin = (question: { id: string; data: any }) =>
    question.id !== "matching" ||
    question.data.type !== "custom-zone" ||
    zonesOf(question.data.geo).length > 1;
