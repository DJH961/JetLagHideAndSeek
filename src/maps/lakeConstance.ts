/**
 * A ready-made game area: zones Ost and West of the Bodensee Ticket (T 791 of
 * 13 December 2026), with its train stations and the piers of its two ferries.
 * How it was made: docs/lake-constance/findings.md. Outline and stations:
 * © OpenStreetMap contributors (ODbL).
 */
import type { StationSettings } from "@/lib/share/mapState";
import type { MapArea } from "@/maps/engine";

import data from "./lakeConstance.json";

export const LAKE_CONSTANCE = "Lake Constance";
export const DRAWN_AREA = "Drawn area";

type Drawn = { features: { properties?: any }[] } | null | undefined;

export const lakeConstanceArea = (): MapArea => ({
    type: "FeatureCollection",
    features: [
        {
            type: "Feature",
            // Travels with the area to the other phones
            properties: { name: LAKE_CONSTANCE },
            geometry: {
                type: "Polygon",
                // One ring only: place searches join several into one
                coordinates: [data.outline],
            },
        },
    ],
});

export const isLakeConstance = (area: Drawn) =>
    area?.features.length === 1 &&
    area.features[0].properties?.name === LAKE_CONSTANCE;

export const areaLabel = (area: Drawn) =>
    isLakeConstance(area) ? LAKE_CONSTANCE : DRAWN_AREA;

/** Only the listed stations; those with trains on a few days are left out. */
export const lakeConstanceStations = (): Pick<
    StationSettings,
    | "useCustomStations"
    | "includeDefaultStations"
    | "customStations"
    | "disabledStations"
> => ({
    useCustomStations: true,
    includeDefaultStations: false,
    customStations: data.stations.map(({ id, name, lat, lng }) => ({
        id,
        name,
        lat,
        lng,
    })),
    disabledStations: data.stations.filter((x) => x.seasonal).map((x) => x.id),
});
