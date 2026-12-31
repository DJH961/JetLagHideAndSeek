import * as turf from "@turf/turf";
import { z } from "zod";

import { defaultUnit } from "@/lib/context";
import { edition, EDITIONS } from "@/lib/edition";
import { tentacleDistanceNow, valueOf } from "@/lib/game/rules";

import { ICON_COLORS } from "./api/constants";
import { METRIC_IDS } from "./weather";

export const NO_GROUP = "NO_GROUP";

export const determineUnionizedStrings = (
    obj: z.ZodUnion<any> | z.ZodLiteral<any> | z.ZodDefault<any>,
): z.ZodLiteral<any>[] => {
    if (obj instanceof z.ZodUnion) {
        return obj.options.flatMap((option: any) =>
            determineUnionizedStrings(option),
        );
    } else if (obj instanceof z.ZodLiteral) {
        return [obj];
    } else if (obj instanceof z.ZodDefault) {
        return determineUnionizedStrings(obj._def.innerType);
    }
    return [];
};

const unitsSchema = z.union([
    z.literal("miles"),
    z.literal("kilometers"),
    z.literal("meters"),
]);

const iconColorSchema = z.union([
    z.literal("green"),
    z.literal("black"),
    z.literal("blue"),
    z.literal("gold"),
    z.literal("grey"),
    z.literal("orange"),
    z.literal("red"),
    z.literal("violet"),
]);

type IconColor = z.infer<typeof iconColorSchema>;

const randomColor = () =>
    (Object.keys(ICON_COLORS) as IconColor[])[
        Math.floor(Math.random() * Object.keys(ICON_COLORS).length)
    ];

const randomColorExcluding = (excluded: IconColor[] = []) => {
    const options = (Object.keys(ICON_COLORS) as IconColor[]).filter(
        (color) => !excluded.includes(color),
    );

    return options[Math.floor(Math.random() * options.length)];
};

const getDefaultUnit = () => {
    try {
        return defaultUnit.get();
    } catch {
        return "miles";
    }
};

/** Null while the user hasn't chosen (or during a circular import). */
const getEdition = () => {
    try {
        return edition.get();
    } catch {
        return null;
    }
};

const defaultDistanceUnit = () => {
    const chosen = getEdition();
    return chosen ? EDITIONS[chosen].defaultUnit : getDefaultUnit();
};

const defaultTentacle = (locationType: TentacleKind | "custom") =>
    tentacleDistanceNow(
        getEdition() ?? (getDefaultUnit() === "miles" ? "imperial" : "metric"),
        locationType,
    );

/** JSON stores NaN as null; both mean "use the default". */
const isBlank = (value: unknown) => value === null || Number.isNaN(value);

const radiusNumber = (fallback: () => number) =>
    z.preprocess(
        (value) => (isBlank(value) ? undefined : value),
        z
            .number()
            .min(0, "You cannot have a negative radius")
            .default(fallback),
    );

/** A blank tentacle radius gets the default, in the question's own unit. */
const fillTentacleRadius = (data: unknown) => {
    const { radius, unit, locationType } = (data ?? {}) as any;
    if (!isBlank(radius) || !unitsSchema.safeParse(unit).success) return data;

    const fallback = defaultTentacle(
        locationType ? (valueOf(data as object) as TentacleKind) : "theme_park",
    );
    return {
        ...(data as object),
        radius: turf.convertLength(
            fallback.value,
            fallback.unit,
            unit as Units,
        ),
    };
};

const curseFields = {
    /** Id of the curse which drew it; nobody asked it. */
    curse: z.string().optional(),
    curseName: z.string().optional(),
};

const thermometerQuestionSchema = z
    .object({
        latA: z
            .number()
            .min(-90, "Latitude must not overlap with the poles")
            .max(90, "Latitude must not overlap with the poles"),
        lngA: z
            .number()
            .min(-180, "Longitude must not overlap with the antemeridian")
            .max(180, "Longitude must not overlap with the antemeridian"),
        latB: z
            .number()
            .min(-90, "Latitude must not overlap with the poles")
            .max(90, "Latitude must not overlap with the poles"),
        lngB: z
            .number()
            .min(-180, "Longitude must not overlap with the antemeridian")
            .max(180, "Longitude must not overlap with the antemeridian"),
        warmer: z.boolean().default(true),
        /** The distance chosen to travel; absent in older questions. */
        distance: z.object({ value: z.number(), unit: unitsSchema }).optional(),
        /** The aim: where the end pin was when the start was sent. */
        endAtStart: z.object({ lat: z.number(), lng: z.number() }).optional(),
        colorA: iconColorSchema.default(() => randomColorExcluding(["green"])),
        colorB: iconColorSchema.default(() => randomColorExcluding(["green"])),
        /** Note that drag is now synonymous with unlocked */
        drag: z.boolean().default(true),
        collapsed: z.boolean().default(false),
        hidden: z.boolean().default(false),
        /** Only the pin is not drawn; the question still counts. */
        pinHidden: z.boolean().optional(),
        /** Nobody can move the pin of this draft until it is unlocked. */
        pinLocked: z.boolean().optional(),
        answered: z.boolean().default(true),
        /** When it was submitted to the hiders of a room; absent for drafts. */
        submittedAt: z.number().optional(),
        ...curseFields,
        /** The place the seekers were sent to by it. */
        cursePlace: z.string().optional(),
    })
    .transform((question) => {
        if (question.colorA === question.colorB) {
            question.colorB = "green";
        }

        return question;
    });

const ordinaryBaseQuestionSchema = z.object({
    lat: z
        .number()
        .min(-90, "Latitude must not overlap with the poles")
        .max(90, "Latitude must not overlap with the poles"),
    lng: z
        .number()
        .min(-180, "Longitude must not overlap with the antemeridian")
        .max(180, "Longitude must not overlap with the antemeridian"),
    /** Note that drag is now synonymous with unlocked */
    drag: z.boolean().default(true),
    color: iconColorSchema.default(randomColor),
    collapsed: z.boolean().default(false),
    hidden: z.boolean().default(false),
    /** Only the pin is not drawn; the question still counts. */
    pinHidden: z.boolean().optional(),
    /** Nobody can move the pin of this draft until it is unlocked. */
    pinLocked: z.boolean().optional(),
    /** False until the hider's answer is entered. Old data counts as true. */
    answered: z.boolean().default(true),
    /** When it was submitted to the hiders of a room; absent for drafts. */
    submittedAt: z.number().optional(),
});

const radiusQuestionSchema = ordinaryBaseQuestionSchema.extend({
    radius: radiusNumber(() => 50),
    unit: unitsSchema.default(defaultDistanceUnit),
    within: z.boolean().default(true),
    ...curseFields,
});

const tentacleLocationsFifteen = z.union([
    z.literal("theme_park").describe("Theme Parks"),
    z.literal("zoo").describe("Zoos"),
    z.literal("aquarium").describe("Aquariums"),
]);

/** Questions of an area pack; `local` is the id of one of its `questions`. */
const localSchema = z.literal("local").describe("Regional Question");
const localIdSchema = z.string().regex(/^[a-z0-9-]+$/);

/** Lines, not places: see `metro.ts`. */
const metroSchema = z.literal("metro").describe("Metro Lines");

const tentacleLocationsOne = z.union([
    z.literal("museum").describe("Museums"),
    z.literal("hospital").describe("Hospitals"),
    z.literal("cinema").describe("Movie Theaters"),
    z.literal("library").describe("Libraries"),
]);

const pointFeatureSchema = z.object({
    type: z.literal("Feature"),
    geometry: z.object({
        type: z.literal("Point"),
        coordinates: z.array(z.number()),
    }),
    id: z.union([z.string(), z.number(), z.undefined()]).optional(),
    // Keeps the OSM id and anything else known about the place
    properties: z
        .object({
            name: z.any(),
        })
        .passthrough(),
});

const apiLocationSchema = z.union([
    z.literal("golf_course"),
    z.literal("consulate"),
    z.literal("park"),
    z.literal("peak"),
    tentacleLocationsFifteen,
    tentacleLocationsOne,
]);

const baseTentacleQuestionSchema = ordinaryBaseQuestionSchema.extend({
    radius: radiusNumber(() => defaultTentacle("custom").value),
    unit: unitsSchema.default(() => defaultTentacle("custom").unit),
    location: z.union([pointFeatureSchema, z.literal(false)]).default(false),
});
const tentacleQuestionSpecificSchemaFifteen = baseTentacleQuestionSchema.extend(
    {
        locationType: z
            .union([tentacleLocationsFifteen, metroSchema])
            .default("theme_park"),
        places: z.array(z.any()).optional(),
    },
);

const tentacleQuestionSpecificSchemaOne = baseTentacleQuestionSchema.extend({
    radius: radiusNumber(() => defaultTentacle("museum").value),
    unit: unitsSchema.default(() => defaultTentacle("museum").unit),
    locationType: tentacleLocationsOne,
    places: z.array(z.any()).optional(),
});

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const encompassingTentacleQuestionSchema = baseTentacleQuestionSchema.extend({
    locationType: apiLocationSchema,
    places: z.array(z.any()).optional(),
});

const customTentacleQuestionSchema = baseTentacleQuestionSchema.extend({
    locationType: z.literal("custom").describe("Custom Locations"),
    places: z.array(pointFeatureSchema),
});

const localTentacleQuestionSchema = baseTentacleQuestionSchema.extend({
    locationType: localSchema,
    local: localIdSchema,
});

export const tentacleQuestionSchema = z.union([
    customTentacleQuestionSchema.describe(NO_GROUP),
    localTentacleQuestionSchema.describe(NO_GROUP),
    tentacleQuestionSpecificSchemaFifteen.describe("15 Miles (Typically)"),
    tentacleQuestionSpecificSchemaOne.describe("1 Mile (Typically)"),
]);

const baseMatchingQuestionSchema = ordinaryBaseQuestionSchema.extend({
    same: z.boolean().default(true),
    /** Absent where the rules ask for a yes or no only. */
    lengthComparison: z.enum(["shorter", "longer", "same"]).optional(),
    /** The answer "There is none", see `none.ts`. */
    none: z.boolean().optional(),
});

const ordinaryMatchingQuestionSchema = baseMatchingQuestionSchema.extend({
    type: z
        .union([
            z
                .literal("airport")
                .describe("Commercial Airport In Zone Question"),
            z
                .literal("major-city")
                .describe("Major City (1,000,000+ people) In Zone Question"),
            z
                .literal("aquarium-full")
                .describe("Aquarium Question (Small+Medium Games)"),
            z.literal("zoo-full").describe("Zoo Question (Small+Medium Games)"),
            z
                .literal("theme_park-full")
                .describe("Theme Park Question (Small+Medium Games)"),
            z
                .literal("peak-full")
                .describe("Mountain Question (Small+Medium Games)"),
            z
                .literal("museum-full")
                .describe("Museum Question (Small+Medium Games)"),
            z
                .literal("hospital-full")
                .describe("Hospital Question (Small+Medium Games)"),
            z
                .literal("cinema-full")
                .describe("Cinema Question (Small+Medium Games)"),
            z
                .literal("library-full")
                .describe("Library Question (Small+Medium Games)"),
            z
                .literal("golf_course-full")
                .describe("Golf Course Question (Small+Medium Games)"),
            z
                .literal("consulate-full")
                .describe("Foreign Consulate Question (Small+Medium Games)"),
            z
                .literal("park-full")
                .describe("Park Question (Small+Medium Games)"),
            z
                .literal("zoo-aquarium-full")
                .describe("Zoo Or Aquarium Question (Expert Mode)"),
            z
                .literal("foreign-country")
                .describe("Same Nearest Foreign Country"),
            z.literal("landmass").describe("Same Landmass"),
            z.literal("elevation").describe("Same Elevation Band"),
            z.literal("ecoregion").describe("Same Ecoregion"),
            z.literal("sea").describe("Same Nearest Sea"),
            z.literal("degree-lat").describe("Same Degree Of Latitude"),
            z.literal("degree-lng").describe("Same Degree Of Longitude"),
            z.literal("street").describe("Same Street Or Path"),
        ])
        .default("airport"),
    /** Questions about degrees: 1 in large games, 0.1 in the others. */
    step: z.number().positive().optional(),
});

const zoneMatchingQuestionsSchema = baseMatchingQuestionSchema.extend({
    type: z.union([
        z.literal("zone").describe("Zone Question"),
        z
            .literal("letter-zone")
            .describe("Zone Starts With Same Letter Question"),
    ]),
    cat: z
        .object({
            adminLevel: z.union([
                z.literal(2),
                z.literal(3),
                z.literal(4),
                z.literal(5),
                z.literal(6),
                z.literal(7),
                z.literal(8),
                z.literal(9),
                z.literal(10),
            ]),
        })
        .default(() => ({ adminLevel: 3 }) as { adminLevel: 3 }),
});

const homeGameMatchingQuestionsSchema = baseMatchingQuestionSchema.extend({
    type: z.union([
        z.literal("aquarium").describe("Aquarium Question"),
        z.literal("zoo").describe("Zoo Question"),
        z.literal("theme_park").describe("Theme Park Question"),
        z.literal("peak").describe("Mountain Question"),
        z.literal("museum").describe("Museum Question"),
        z.literal("hospital").describe("Hospital Question"),
        z.literal("cinema").describe("Cinema Question"),
        z.literal("library").describe("Library Question"),
        z.literal("golf_course").describe("Golf Course Question"),
        z.literal("consulate").describe("Foreign Consulate Question"),
        z.literal("park").describe("Park Question"),
    ]),
});

const hidingZoneMatchingQuestionsSchema = baseMatchingQuestionSchema.extend({
    type: z.union([
        z
            .literal("same-first-letter-station")
            .describe("Station Starts With Same Letter Question"),
        z
            .literal("same-length-station")
            .describe("Station Has Same Length Question"),
        z
            .literal("same-train-line")
            .describe("Station On Same Train Line Question"),
        z.literal("same-line").describe("My Line Reaches Your Station"),
        z.literal("same-mode").describe("My Transport Stops At Your Station"),
    ]),
    /** The seekers' line as in `LineData`, for questions about lines. */
    line: z.string().optional(),
});

const customMatchingQuestionSchema = baseMatchingQuestionSchema.extend({
    type: z.union([
        z.literal("custom-zone").describe("Custom Zone Question"),
        z.literal("custom-points").describe("Custom Points Question"),
    ]),
    geo: z.any(),
});

const localMatchingQuestionSchema = baseMatchingQuestionSchema.extend({
    type: localSchema,
    local: localIdSchema,
});

export const matchingQuestionSchema = z.union([
    zoneMatchingQuestionsSchema.describe(NO_GROUP),
    localMatchingQuestionSchema.describe(NO_GROUP),
    ordinaryMatchingQuestionSchema.describe(NO_GROUP),
    customMatchingQuestionSchema.describe(NO_GROUP),
    hidingZoneMatchingQuestionsSchema.describe("Hiding Zone Mode"),
    homeGameMatchingQuestionsSchema.describe("Hiding Zone Mode"),
]);

/** Of expert mode, see `weather.ts`. */
const weatherQuestionSchema = ordinaryBaseQuestionSchema.extend({
    metric: z.enum(METRIC_IDS).default("temperature"),
    higher: z.boolean().default(true),
    /** What both sides compare; set anew until the question is asked. */
    field: z
        .object({
            box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
            columns: z.number().int().min(2).max(50),
            rows: z.number().int().min(2).max(50),
            values: z.array(z.number()).max(2500),
            at: z.number(),
            loadedAt: z.number(),
        })
        .optional(),
});

const baseMeasuringQuestionSchema = ordinaryBaseQuestionSchema.extend({
    hiderCloser: z.boolean().default(true),
    /** The answer "There is none", see `none.ts`. */
    none: z.boolean().optional(),
});

const ordinaryMeasuringQuestionSchema = baseMeasuringQuestionSchema.extend({
    type: z
        .union([
            z.literal("coastline").describe("Coastline Question"),
            z
                .literal("airport")
                .describe("Commercial Airport In Zone Question"),
            z
                .literal("city")
                .describe("Major City (1,000,000+ people) Question"),
            z
                .literal("highspeed-measure-shinkansen")
                .describe("High-Speed Rail Question"),
            z.literal("admin-measure").describe("Admin Border Question"),
            z
                .literal("aquarium-full")
                .describe("Aquarium Question (Small+Medium Games)"),
            z.literal("zoo-full").describe("Zoo Question (Small+Medium Games)"),
            z
                .literal("theme_park-full")
                .describe("Theme Park Question (Small+Medium Games)"),
            z
                .literal("peak-full")
                .describe("Mountain Question (Small+Medium Games)"),
            z
                .literal("museum-full")
                .describe("Museum Question (Small+Medium Games)"),
            z
                .literal("hospital-full")
                .describe("Hospital Question (Small+Medium Games)"),
            z
                .literal("cinema-full")
                .describe("Cinema Question (Small+Medium Games)"),
            z
                .literal("library-full")
                .describe("Library Question (Small+Medium Games)"),
            z
                .literal("golf_course-full")
                .describe("Golf Course Question (Small+Medium Games)"),
            z
                .literal("consulate-full")
                .describe("Foreign Consulate Question (Small+Medium Games)"),
            z
                .literal("park-full")
                .describe("Park Question (Small+Medium Games)"),
            z.literal("water").describe("Body Of Water Question"),
            z.literal("sea-level").describe("Sea Level Question"),
        ])
        .default("coastline"),
    cat: z
        .object({
            adminLevel: z.union([
                z.literal(2),
                z.literal(3),
                z.literal(4),
                z.literal(5),
                z.literal(6),
                z.literal(7),
                z.literal(8),
                z.literal(9),
                z.literal(10),
            ]),
            zoneName: z.string().optional(),
        })
        .optional(),
});

const hidingZoneMeasuringQuestionsSchema = baseMeasuringQuestionSchema.extend({
    type: z.union([
        z.literal("mcdonalds").describe("McDonald's Question"),
        z.literal("seven11").describe("7-Eleven Question"),
        z.literal("rail-measure").describe("Train Station Question"),
    ]),
});

const homeGameMeasuringQuestionsSchema = baseMeasuringQuestionSchema.extend({
    type: z.union([
        z.literal("aquarium").describe("Aquarium Question"),
        z.literal("zoo").describe("Zoo Question"),
        z.literal("theme_park").describe("Theme Park Question"),
        z.literal("peak").describe("Mountain Question"),
        z.literal("museum").describe("Museum Question"),
        z.literal("hospital").describe("Hospital Question"),
        z.literal("cinema").describe("Cinema Question"),
        z.literal("library").describe("Library Question"),
        z.literal("golf_course").describe("Golf Course Question"),
        z.literal("consulate").describe("Foreign Consulate Question"),
        z.literal("park").describe("Park Question"),
    ]),
});

const customMeasuringQuestionSchema = baseMeasuringQuestionSchema.extend({
    type: z.literal("custom-measure").describe("Custom Measuring Question"),
    geo: z.any(),
});

const localMeasuringQuestionSchema = baseMeasuringQuestionSchema.extend({
    type: localSchema,
    local: localIdSchema,
});

export const measuringQuestionSchema = z.union([
    ordinaryMeasuringQuestionSchema.describe(NO_GROUP),
    localMeasuringQuestionSchema.describe(NO_GROUP),
    customMeasuringQuestionSchema.describe(NO_GROUP),
    hidingZoneMeasuringQuestionsSchema.describe("Hiding Zone Mode"),
    homeGameMeasuringQuestionsSchema.describe("Hiding Zone Mode"),
]);

export const questionSchema = z.union([
    z.object({
        id: z.literal("radius"),
        key: z.number().default(Math.random),
        data: radiusQuestionSchema,
    }),
    z.object({
        id: z.literal("thermometer"),
        key: z.number().default(Math.random),
        data: thermometerQuestionSchema,
    }),
    z.object({
        id: z.literal("tentacles"),
        key: z.number().default(Math.random),
        data: z.preprocess(fillTentacleRadius, tentacleQuestionSchema),
    }),
    z.object({
        id: z.literal("measuring"),
        key: z.number().default(Math.random),
        data: measuringQuestionSchema,
    }),
    z.object({
        id: z.literal("matching"),
        key: z.number().default(Math.random),
        data: matchingQuestionSchema,
    }),
    z.object({
        id: z.literal("weather"),
        key: z.number().default(Math.random),
        data: weatherQuestionSchema,
    }),
]);

/** Kinds which are no longer asked: such a stored question is left out. */
const dropRemoved = (list: unknown) =>
    Array.isArray(list)
        ? list.filter((q) => q?.data?.type !== "same-line-group")
        : list;

export const questionsSchema = z.preprocess(
    dropRemoved,
    z.array(questionSchema),
);

export type Units = z.infer<typeof unitsSchema>;
export type RadiusQuestion = z.infer<typeof radiusQuestionSchema>;
export type ThermometerQuestion = z.infer<typeof thermometerQuestionSchema>;
export type TentacleQuestion = z.infer<typeof tentacleQuestionSchema>;
export type APILocations = z.infer<typeof apiLocationSchema>;
/** What tentacles can be about, besides custom places. */
export type TentacleKind =
    | APILocations
    | z.infer<typeof metroSchema>
    /** A regional one, see `valueOf` in `rules.ts`. */
    | `local:${string}`;
export type MatchingQuestion = z.infer<typeof matchingQuestionSchema>;
export type HomeGameMatchingQuestions = z.infer<
    typeof homeGameMatchingQuestionsSchema
>;
export type ZoneMatchingQuestions = z.infer<typeof zoneMatchingQuestionsSchema>;
export type CustomMatchingQuestion = z.infer<
    typeof customMatchingQuestionSchema
>;
export type CustomMeasuringQuestion = z.infer<
    typeof customMeasuringQuestionSchema
>;
export type MeasuringQuestion = z.infer<typeof measuringQuestionSchema>;
export type HomeGameMeasuringQuestions = z.infer<
    typeof homeGameMeasuringQuestionsSchema
>;
export type Question = z.infer<typeof questionSchema>;
export type WeatherQuestion = z.infer<typeof weatherQuestionSchema>;
export type Questions = z.infer<typeof questionsSchema>;
export type DeepPartial<T> = {
    [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};
export type TraditionalTentacleQuestion =
    | z.infer<typeof tentacleQuestionSpecificSchemaFifteen>
    | z.infer<typeof tentacleQuestionSpecificSchemaOne>;
export type EncompassingTentacleQuestionSchema = z.infer<
    typeof encompassingTentacleQuestionSchema
>;
export type CustomTentacleQuestion = z.infer<
    typeof customTentacleQuestionSchema
>;
