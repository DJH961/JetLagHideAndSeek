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

/** A regional curse, one of those in `cards.json`. */
export const cardSchema = z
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

/** A question of the place itself, asked while its regional game is on. */
const regionalQuestionSchema = z
    .object({
        /** Kept in records and in the house rules; never change it. */
        id: z.string().regex(/^[a-z0-9-]+$/),
        name: z.string().min(1),
        plural: z.string().min(1),
        /** Where it stands in the menu, among the usual ones. */
        group: z.enum(["Transit", "Places of interest", "Natural"]),
        /** Places, lines such as a shore, or how a station's name ends. */
        about: z.enum(["points", "lines", "ending"]),
        /** The key in `places.json`; absent for "ending". */
        set: z.string().optional(),
        /** Endings of station names; none of them counts as one of its own. */
        endings: z.array(z.string().min(1)).optional(),
        /** Each is one question with a switch of its own. */
        kinds: z
            .array(
                z
                    .object({
                        kind: z.enum(["matching", "measuring", "tentacles"]),
                        /** Tentacles: how far they reach, in km. */
                        reach: z.number().positive().optional(),
                        /** Starts switched off. */
                        off: z.boolean().optional(),
                    })
                    .strict()
                    .refine((x) => (x.kind === "tentacles") === !!x.reach),
            )
            .min(1),
    })
    .strict()
    .refine((x) => (x.about === "ending" ? !!x.endings : !!x.set));

const regionalPhotoSchema = z
    .object({
        id: z.string().regex(/^[a-z0-9-]+$/),
        name: z.string().min(1),
        must: z.array(z.string()),
        note: z.string().optional(),
    })
    .strict();

/** Ships which the players can add to a ready-made area, line by line. */
const shipSchema = z
    .object({
        id: z.string().regex(/^[a-z0-9-]+$/),
        name: z.string().min(1),
        /** Whether the ticket of the area covers it. */
        ticket: z.enum(["included", "extra"]),
        season: z.string().optional(),
        trips: z.string().optional(),
        price: z.string().optional(),
        link: z.string().url().optional(),
        /** Names of its lines in `lines.json`. */
        lines: z.array(z.string()),
        stops: z
            .array(
                readyStationSchema
                    .pick({ id: true, name: true, lat: true, lng: true })
                    .extend({
                        /** Belongs to this listed station, so adds none. */
                        at: z.string().optional(),
                        /** Stays off when the line is switched on. */
                        off: z.boolean().optional(),
                    })
                    .strict(),
            )
            .min(2),
    })
    .strict();

export type RegionalQuestion = z.infer<typeof regionalQuestionSchema>;
export type RegionalPhoto = z.infer<typeof regionalPhotoSchema>;
export type Ship = z.infer<typeof shipSchema>;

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
                modes: z
                    .array(
                        z.enum(["train", "tram", "bus", "ferry", "funicular"]),
                    )
                    .optional(),
            })
            .strict()
            .optional(),
        /** `public/areas/<id>/service.json`. */
        timetable: z.object({ credit: z.string() }).strict().optional(),
        /** `public/areas/<id>/places.json`, for `questions`. */
        placeData: z.object({ version: z.string() }).strict().optional(),
        questions: z.array(regionalQuestionSchema).optional(),
        /** Subjects which start switched off while the regional game is on. */
        swapsOut: z
            .array(z.string().regex(/^(matching|measuring|tentacles):[\w-]+$/))
            .optional(),
        /** Subjects which start on with it, though they are off elsewhere. */
        swapsIn: z
            .array(z.string().regex(/^(matching|measuring|tentacles):[\w-]+$/))
            .optional(),
        photos: z.array(regionalPhotoSchema).optional(),
        ships: z.array(shipSchema).optional(),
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
        /** `cards.json` here: curses about the place. */
        cards: z.boolean().optional(),
        /** A game area ready to pick, with its own station list. */
        ready: z
            .object({
                /** Other names the search finds it by. */
                aliases: z.array(z.string()).optional(),
                /** Where it is, below the name in the search. */
                detail: z.string().optional(),
                outline: z.array(lngLat).min(4),
                stations: z.array(readyStationSchema),
                /**
                 * What a game here starts with, in place of what its size
                 * suggests. Without `minutes` the hiding time of the rulebook.
                 */
                start: z
                    .object({
                        size: z.enum(["small", "medium", "large"]),
                        minutes: z.number().int().positive().optional(),
                    })
                    .strict()
                    .optional(),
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

const files = import.meta.glob("../areas/*/{zones,stations,cards}.json", {
    import: "default",
});

type AreaFile = "zones" | "stations" | "cards";

export const hasAreaFile = (pack: AreaPack, name: AreaFile) =>
    `../areas/${pack.id}/${name}.json` in files;

export const loadAreaFile = async (
    pack: AreaPack,
    name: AreaFile,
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
        box: turf.bbox(area),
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

/** Larger parts of an area say enough about where it is. */
const MOST_PARTS = 20;
/** Points looked at across each part, in both directions. */
const STEPS = 14;

/** How much of an area lies within the pack, from 0 to 1. */
export const shareInPack = (
    pack: AreaPack,
    area: {
        features: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>[];
    },
) => {
    const shape = shapeOf(pack);
    if (!shape || !area.features.length) return 0;
    const [w, s, e, n] = turf.bbox(shape.area);
    const whole = turf.bbox(turf.featureCollection(area.features));
    if (whole[0] > e || whole[2] < w || whole[1] > n || whole[3] < s) return 0;
    const parts = turf
        .flatten(turf.featureCollection(area.features))
        .features.map((part) => ({ part, size: turf.area(part) }))
        .sort((a, b) => b.size - a.size)
        .slice(0, MOST_PARTS);
    let inside = 0;
    let total = 0;
    for (const { part, size } of parts) {
        const [west, south, east, north] = turf.bbox(part);
        const points: [number, number][] = [];
        for (let i = 0; i < STEPS * STEPS; i++) {
            const point: [number, number] = [
                west + (((i % STEPS) + 0.5) / STEPS) * (east - west),
                south +
                    ((Math.floor(i / STEPS) + 0.5) / STEPS) * (north - south),
            ];
            if (turf.booleanPointInPolygon(point, part)) points.push(point);
        }
        if (!points.length) {
            points.push(part.geometry.coordinates[0][0] as [number, number]);
        }
        const held = points.filter((p) =>
            turf.booleanPointInPolygon(p, shape.area),
        );
        // A part without an area, such as a place of one point, still counts
        inside += ((size || 1) * held.length) / points.length;
        total += size || 1;
    }
    return inside / total;
};

/** A border is only known to about 100 m, and so are stations at it. */
const BORDER_METRES = 500;

/** Far from it, so that the long way around the border can be left out. */
const isFar = (pack: AreaPack, lat: number, lng: number) => {
    const shape = shapeOf(pack);
    if (!shape) return true;
    const [west, south, east, north] = shape.box;
    const up = BORDER_METRES / 100_000;
    const aside = up / Math.cos((lat * Math.PI) / 180);
    return (
        lat < south - up ||
        lat > north + up ||
        lng < west - aside ||
        lng > east + aside
    );
};

export const nearPack = (pack: AreaPack, lat: number, lng: number) =>
    !isFar(pack, lat, lng) &&
    (inPack(pack, lat, lng) || metresToBorder(pack, lat, lng) < BORDER_METRES);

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

/** The stops of a ship which are not among the listed stations anyway. */
export const piersOf = (pack: AreaPack, ship: Ship) =>
    ship.stops.filter(
        (stop) => !pack.ready?.stations.some((x) => x.id === stop.id),
    );

/**
 * Only the listed stations, with the ships which the ticket covers; those with
 * trains on a few days are left out.
 */
export const readyStations = (pack: AreaPack) => {
    const piers = _.uniqBy(
        (pack.ships ?? [])
            .filter((x) => x.ticket === "included")
            .flatMap((x) => piersOf(pack, x)),
        "id",
    );
    return {
        useCustomStations: true,
        includeDefaultStations: false,
        customStations: [...pack.ready!.stations, ...piers].map(
            ({ id, name, lat, lng }) => ({ id, name, lat, lng }),
        ),
        disabledStations: [
            ...pack.ready!.stations.filter((x) => x.seasonal),
            ...piers.filter((x) => x.off),
        ].map((x) => x.id),
    };
};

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
        new Map<string, { types: string[] }>(
            AREA_PACKS.flatMap((pack) => [
                ...(pack.ships ?? []).flatMap((ship) =>
                    piersOf(pack, ship).map(
                        (x): [string, { types: string[] }] => [
                            x.id,
                            { types: ["Ferry"] },
                        ],
                    ),
                ),
                ...(pack.ready?.stations ?? []).map((x) => [x.id, x] as const),
            ]),
        ),
);

/**
 * The listed stations, and of the ships' piers those among `stations`. Piers
 * which belong to a listed station are part of it.
 */
const typed = (pack: AreaPack, stations: string[]) => [
    ...pack.ready!.stations,
    ..._.uniqBy(
        (pack.ships ?? []).flatMap((ship) =>
            piersOf(pack, ship)
                .filter((x) => !x.at && stations.includes(x.id))
                .map((x) => ({ id: x.id, types: ["Ferry"], seasonal: x.off })),
        ),
        "id",
    ),
];

/**
 * The tags of a listed station or pier, none for any other. Looked up and not saved
 * with the list, so lists from before the types have them too.
 */
export const listedTags = (id: string): Record<string, string> =>
    Object.assign(
        {},
        ...(listed().get(id)?.types ?? []).map((x) => TYPE_TAGS[x]),
    );

/** How many stations of a type there are, and how many take part. */
export const typeCount = (
    pack: AreaPack,
    type: string,
    disabled: string[],
    /** Ids of the stations of the game, for the piers of ships. */
    stations: string[] = [],
) => {
    const all = typed(pack, stations).filter((x) => x.types.includes(type));
    return {
        all: all.length,
        on: all.filter((x) => !disabled.includes(x.id)).length,
    };
};

/** A train station with a ferry does not tell whether ferries take part. */
export const isTypeOn = (
    pack: AreaPack,
    type: string,
    disabled: string[],
    stations: string[] = [],
) =>
    typed(pack, stations).some(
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
    stations: string[] = [],
) => {
    const ids = typed(pack, stations)
        .filter(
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
