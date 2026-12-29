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

/** The Stations panel's types, as the map's tags. */
const TYPE_TAGS: Record<string, Record<string, string>> = {
    Train: { railway: "station" },
    "Train halt": { railway: "halt" },
    "Light rail": { railway: "halt", light_rail: "yes" },
    Funicular: { railway: "funicular" },
    Ferry: { amenity: "ferry_terminal" },
};

export const LAKE_TYPES = Object.keys(TYPE_TAGS);

const byId = new Map(data.stations.map((x) => [x.id, x]));

/**
 * The tags of a listed station, none for any other. Looked up and not saved
 * with the list, so lists from before the types have them too.
 */
export const listedTags = (id: string): Record<string, string> =>
    Object.assign({}, ...(byId.get(id)?.types ?? []).map((x) => TYPE_TAGS[x]));

/** How many stations of a type there are, and how many take part. */
export const typeCount = (type: string, disabled: string[]) => {
    const all = data.stations.filter((x) => x.types.includes(type));
    return {
        all: all.length,
        on: all.filter((x) => !disabled.includes(x.id)).length,
    };
};

/** A train station with a ferry does not tell whether ferries take part. */
export const isTypeOn = (type: string, disabled: string[]) =>
    data.stations.some(
        (x) =>
            x.types.length === 1 &&
            x.types[0] === type &&
            !disabled.includes(x.id),
    );

/**
 * The stations to switch for a whole type. Those with trains on a few days
 * stay as they are, and a train station with a ferry stays for its trains.
 */
export const switchType = (type: string, on: boolean, disabled: string[]) => {
    const ids = data.stations
        .filter(
            (x) =>
                x.types.includes(type) &&
                disabled.includes(x.id) === on &&
                (on
                    ? !x.seasonal
                    : x.types.every(
                          (y) => y === type || !isTypeOn(y, disabled),
                      )),
        )
        .map((x) => x.id);
    return on ? { on: ids } : { off: ids };
};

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
