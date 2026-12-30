/**
 * Area packs: what the app knows about a place beyond the map. A folder in
 * `src/areas` with an `area.json` is all a new place needs; see docs/areas.md.
 * Pure, without stores.
 */
import * as turf from "@turf/turf";
import _ from "lodash";
import { z } from "zod";

import type { MapArea } from "@/maps/engine";

const lngLat = z.tuple([z.number(), z.number()]);

const cardSchema = z
    .object({
        /** Kept in records and in the house rules; never change it. */
        id: z.string().min(1),
        name: z.string().min(1),
        cost: z.string(),
        blocks: z.boolean(),
        task: z.string().min(1).max(300),
        minutes: z.tuple([z.number(), z.number(), z.number()]).optional(),
        /** A key of `cardRegions`: for games within that part only. */
        region: z.string().optional(),
        /** What the app gives besides the text, as in `curseSpecs.ts`. */
        spec: z
            .object({ details: z.array(z.string()) })
            .passthrough()
            .optional(),
    })
    .strict();

const readyStationSchema = z.object({
    id: z.string(),
    name: z.string(),
    lat: z.number(),
    lng: z.number(),
    types: z.array(z.string()).default([]),
    /** Trains on a few days only: starts switched off. */
    seasonal: z.boolean().optional(),
});

export const manifestSchema = z
    .object({
        id: z.string().regex(/^[a-z0-9-]+$/),
        name: z.string().min(1),
        version: z.string().min(1),
        credits: z.string().optional(),
        /** ISO code, for games chosen by places instead of a drawn area. */
        country: z.string().length(2).optional(),
        /** The OpenStreetMap relation of the whole area. */
        relation: z.number().int().optional(),
        /** The outline, to within about 100 m, closed; else that of `ready`. */
        border: z.array(lngLat).min(4).optional(),
        timeZone: z.string().optional(),
        levels: z
            .array(
                z
                    .object({
                        level: z.number().int().min(2).max(10),
                        label: z.string(),
                        noun: z.string(),
                        /** Shown after the label, such as "city only". */
                        note: z.string().optional(),
                        /** Why a point has no zone of this level. */
                        missing: z.string().optional(),
                        /** Its zones also matter beyond the border. */
                        abroad: z.boolean().optional(),
                    })
                    .strict(),
            )
            .optional(),
        defaultLevel: z.number().int().optional(),
        /** `zones.json` here: zones of the levels without a map server. */
        zones: z.boolean().optional(),
        /** `stations.json` here: the train stations without a map server. */
        stations: z.boolean().optional(),
        /** `public/areas/<id>/lines.json`. */
        lineData: z
            .object({
                version: z.string(),
                /** What the file holds, when that is not everything. */
                modes: z.array(z.enum(["train", "tram", "bus"])).optional(),
            })
            .strict()
            .optional(),
        /** `public/areas/<id>/service.json`. */
        timetable: z.object({ credit: z.string() }).strict().optional(),
        cardRegions: z
            .record(
                z.string(),
                z
                    .object({
                        label: z.string(),
                        /** West, south, east, north. */
                        bbox: z.tuple([
                            z.number(),
                            z.number(),
                            z.number(),
                            z.number(),
                        ]),
                        /** A wider game is not within the region. */
                        maxKm: z.number(),
                    })
                    .strict(),
            )
            .optional(),
        cards: z.array(cardSchema).optional(),
        /** A game area ready to pick, with its own station list. */
        ready: z
            .object({
                /** Other names the search finds it by. */
                aliases: z.array(z.string()).optional(),
                /** Where it is, below the name in the search. */
                detail: z.string().optional(),
                outline: z.array(lngLat).min(4),
                stations: z.array(readyStationSchema),
                /** Owns station edits saved before there were several. */
                legacyStationEdits: z.boolean().optional(),
            })
            .strict()
            .optional(),
    })
    .strict();

export type AreaPack = z.infer<typeof manifestSchema>;

const manifests = import.meta.glob("../areas/*/area.json", {
    eager: true,
    import: "default",
});

export const AREA_PACKS: AreaPack[] = _.sortBy(
    Object.values(manifests).map((x) => manifestSchema.parse(x)),
    "id",
);

export const packById = (id: string | undefined) =>
    AREA_PACKS.find((x) => x.id === id);

/* Data files, loaded when needed */

const files = import.meta.glob("../areas/*/{zones,stations}.json", {
    import: "default",
});

export const hasAreaFile = (pack: AreaPack, name: "zones" | "stations") =>
    `../areas/${pack.id}/${name}.json` in files;

export const loadAreaFile = async (
    pack: AreaPack,
    name: "zones" | "stations",
): Promise<unknown> => files[`../areas/${pack.id}/${name}.json`]?.();

/** Address of a file in `public/areas/<id>/`. */
export const publicAreaFile = (pack: AreaPack, name: string) =>
    `${import.meta.env.BASE_URL.replace(/\/?$/, "/")}areas/${pack.id}/${name}`;

/* Where a pack applies */

const shapeOf = _.memoize((pack: AreaPack) => {
    const outline = pack.border ?? pack.ready?.outline;
    if (!outline) return null;
    const area = turf.polygon([outline]);
    return {
        area,
        border: turf.polygonToLine(area) as GeoJSON.Feature<GeoJSON.LineString>,
    };
});

export const inPack = (pack: AreaPack, lat: number, lng: number) => {
    const shape = shapeOf(pack);
    return !!shape && turf.booleanPointInPolygon([lng, lat], shape.area);
};

export const metresToBorder = (pack: AreaPack, lat: number, lng: number) => {
    const shape = shapeOf(pack);
    return shape
        ? turf.pointToLineDistance([lng, lat], shape.border, {
              units: "meters",
          })
        : Infinity;
};

/** A border is only known to about 100 m, and so are stations at it. */
const BORDER_METRES = 500;

export const nearPack = (pack: AreaPack, lat: number, lng: number) =>
    inPack(pack, lat, lng) || metresToBorder(pack, lat, lng) < BORDER_METRES;

/** The first pack around a point which has what is wanted. */
export const packAt = (
    lat: number,
    lng: number,
    wanted: (pack: AreaPack) => unknown = () => true,
) => AREA_PACKS.find((x) => wanted(x) && inPack(x, lat, lng));

/* Zone levels */

export const levelPackAt = (lat: number, lng: number) =>
    packAt(lat, lng, (x) => x.levels?.length);

export const levelsAt = (lat: number, lng: number) =>
    levelPackAt(lat, lng)?.levels ?? null;

const levelAt = (lat: number, lng: number, level: number) =>
    levelsAt(lat, lng)?.find((x) => x.level === level);

/** The level to start a new question with. */
export const defaultZoneLevel = <T extends number>(
    lat: number,
    lng: number,
    elsewhere: T,
) => (levelPackAt(lat, lng)?.defaultLevel ?? elsewhere) as T;

/** "canton" where a pack says so, "zone, level 4" elsewhere. */
export const zoneNoun = (lat: number, lng: number, level: number) =>
    levelAt(lat, lng, level)?.noun ?? `zone, level ${level}`;

/** Why there is no zone of this level here; null where no pack knows. */
export const noZoneReason = (lat: number, lng: number, level: number) => {
    const pack = levelPackAt(lat, lng);
    if (!pack) return null;
    const found = levelAt(lat, lng, level);
    if (!found) {
        return `${pack.name} has no level ${level} zones. Choose another zone level.`;
    }
    return (
        found.missing ??
        `Not in any ${found.noun}. Move the point away from the border.`
    );
};

/* Ready-made game areas */

type Drawn = { features: { properties?: any }[] } | null | undefined;

export const DRAWN_AREA = "Drawn area";

/** Told by the name of the area, which travels to the other phones. */
export const readyPackOf = (area: Drawn) =>
    area?.features.length === 1
        ? AREA_PACKS.find(
              (x) => x.ready && x.name === area.features[0].properties?.name,
          )
        : undefined;

const plain = (text: string) =>
    text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Ready-made areas a search is about; found like any other place. */
export const findReady = (search: string) => {
    const wanted = plain(search);
    if (wanted.length < 3) return [];
    return AREA_PACKS.filter((pack) =>
        [pack.name, ...(pack.ready?.aliases ?? [])].some(
            (name) =>
                pack.ready &&
                (plain(name).startsWith(wanted) ||
                    plain(name)
                        .split(" ")
                        .some((word) => word.startsWith(wanted))),
        ),
    );
};

/** As `placeDetail`: "Germany, Austria · about 150 × 160 km". */
export const readyDetail = (pack: AreaPack, unit: "kilometers" | "miles") => {
    const [west, south, east, north] = turf.bbox(
        turf.lineString(pack.ready!.outline),
    );
    const length = (to: [number, number]) =>
        Math.round(turf.distance([west, south], to, { units: unit }));
    const size = `about ${length([east, south])} × ${length([west, north])} ${unit === "miles" ? "mi" : "km"}`;
    return [pack.ready!.detail, size].filter(Boolean).join(" · ");
};

export const areaLabel = (area: Drawn) => readyPackOf(area)?.name ?? DRAWN_AREA;

export const readyArea = (pack: AreaPack): MapArea => ({
    type: "FeatureCollection",
    features: [
        {
            type: "Feature",
            properties: { name: pack.name },
            geometry: {
                type: "Polygon",
                // One ring only: place searches join several into one
                coordinates: [pack.ready!.outline],
            },
        },
    ],
});

/** Only the listed stations; those with trains on a few days are left out. */
export const readyStations = (pack: AreaPack) => ({
    useCustomStations: true,
    includeDefaultStations: false,
    customStations: pack.ready!.stations.map(({ id, name, lat, lng }) => ({
        id,
        name,
        lat,
        lng,
    })),
    disabledStations: pack
        .ready!.stations.filter((x) => x.seasonal)
        .map((x) => x.id),
});

/** The Stations panel's types, as the map's tags. */
const TYPE_TAGS: Record<string, Record<string, string>> = {
    Train: { railway: "station" },
    "Train halt": { railway: "halt" },
    "Light rail": { railway: "halt", light_rail: "yes" },
    Funicular: { railway: "funicular" },
    Ferry: { amenity: "ferry_terminal" },
};

/** The types the listed stations of a pack have. */
export const readyTypes = (pack: AreaPack) =>
    Object.keys(TYPE_TAGS).filter((type) =>
        pack.ready?.stations.some((x) => x.types.includes(type)),
    );

const listed = _.memoize(
    () =>
        new Map(
            AREA_PACKS.flatMap((x) => x.ready?.stations ?? []).map((x) => [
                x.id,
                x,
            ]),
        ),
);

/**
 * The tags of a listed station, none for any other. Looked up and not saved
 * with the list, so lists from before the types have them too.
 */
export const listedTags = (id: string): Record<string, string> =>
    Object.assign(
        {},
        ...(listed().get(id)?.types ?? []).map((x) => TYPE_TAGS[x]),
    );

/** How many stations of a type there are, and how many take part. */
export const typeCount = (pack: AreaPack, type: string, disabled: string[]) => {
    const all = pack.ready!.stations.filter((x) => x.types.includes(type));
    return {
        all: all.length,
        on: all.filter((x) => !disabled.includes(x.id)).length,
    };
};

/** A train station with a ferry does not tell whether ferries take part. */
export const isTypeOn = (pack: AreaPack, type: string, disabled: string[]) =>
    pack.ready!.stations.some(
        (x) =>
            x.types.length === 1 &&
            x.types[0] === type &&
            !disabled.includes(x.id),
    );

/**
 * The stations to switch for a whole type. Those with trains on a few days
 * stay as they are, and a train station with a ferry stays for its trains.
 */
export const switchType = (
    pack: AreaPack,
    type: string,
    on: boolean,
    disabled: string[],
) => {
    const ids = pack
        .ready!.stations.filter(
            (x) =>
                x.types.includes(type) &&
                disabled.includes(x.id) === on &&
                (on
                    ? !x.seasonal
                    : x.types.every(
                          (y) => y === type || !isTypeOn(pack, y, disabled),
                      )),
        )
        .map((x) => x.id);
    return on ? { on: ids } : { off: ids };
};
