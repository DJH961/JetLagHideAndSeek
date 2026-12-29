import { persistentAtom } from "@nanostores/persistent";

import type { APILocations, Units } from "@/maps/schema";

export type Edition = "metric" | "imperial";

export interface Distance {
    value: number;
    unit: Units;
}

const km = (value: number): Distance => ({ value, unit: "kilometers" });
const m = (value: number): Distance => ({ value, unit: "meters" });
const mi = (value: number): Distance => ({ value, unit: "miles" });

/** The distances printed on the cards of each edition. */
export const EDITIONS = {
    metric: {
        defaultUnit: "kilometers",
        hidingRadius: { small: m(500), medium: m(500), large: km(1) },
        tentacles: { near: km(2), far: km(25) },
        thermometer: [km(1), km(5), km(15), km(75)],
        radar: [
            m(500),
            km(1),
            km(2),
            km(5),
            km(10),
            km(15),
            km(40),
            km(80),
            km(160),
        ],
    },
    imperial: {
        defaultUnit: "miles",
        hidingRadius: { small: mi(0.25), medium: mi(0.25), large: mi(0.5) },
        tentacles: { near: mi(1), far: mi(15) },
        thermometer: [mi(0.5), mi(3), mi(10), mi(50)],
        radar: [
            mi(0.25),
            mi(0.5),
            mi(1),
            mi(3),
            mi(5),
            mi(10),
            mi(25),
            mi(50),
            mi(100),
        ],
    },
} as const satisfies Record<
    Edition,
    {
        defaultUnit: Units;
        hidingRadius: Record<"small" | "medium" | "large", Distance>;
        /** Near: museum, library, cinema, hospital. Far: zoo, aquarium, theme park. */
        tentacles: Record<"near" | "far", Distance>;
        thermometer: Distance[];
        radar: Distance[];
    }
>;

/** Null only before the first start, which sets Metric. */
export const edition = persistentAtom<Edition | null>("edition", null, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

export type GameSize = "small" | "medium" | "large";

/** Expert mode has its own, shorter lists; see `docs/expert-mode-rules.md`. */
export const EXPERT_DISTANCES: Record<
    Edition,
    Record<"radius" | "thermometer", Record<GameSize, Distance[]>>
> = {
    metric: {
        radius: {
            small: [m(500), km(1), km(2), km(5), km(10)],
            medium: [m(500), km(1), km(2), km(5), km(10)],
            large: [m(500), km(10), km(15), km(40), km(80)],
        },
        thermometer: {
            small: [km(3), km(10)],
            medium: [km(10), km(15)],
            large: [km(40), km(80)],
        },
    },
    imperial: {
        radius: {
            small: [mi(0.25), mi(0.5), mi(1), mi(3), mi(5)],
            medium: [mi(0.25), mi(0.5), mi(1), mi(3), mi(5)],
            large: [mi(0.25), mi(5), mi(10), mi(25), mi(50)],
        },
        thermometer: {
            small: [mi(2), mi(5)],
            medium: [mi(5), mi(10)],
            large: [mi(25), mi(50)],
        },
    },
};

export const gameSize = persistentAtom<GameSize>("gameSize", "medium", {
    encode: JSON.stringify,
    decode: JSON.parse,
});

const NEAR_TENTACLES = new Set<string>([
    "museum",
    "hospital",
    "cinema",
    "library",
] satisfies APILocations[]);

/** The reach of a tentacle question of this edition for one kind of place. */
export const tentacleDistance = (
    chosen: Edition,
    locationType: APILocations | "custom",
): Distance =>
    EDITIONS[chosen].tentacles[
        NEAR_TENTACLES.has(locationType) ? "near" : "far"
    ];

const UNIT_LABELS: Record<Units, string> = {
    miles: "mi",
    kilometers: "km",
    meters: "m",
};

/** Metric distances below 1 km are shown in whole metres. */
export const formatDistance = ({ value, unit }: Distance): string => {
    if (unit !== "miles") {
        const meters = unit === "meters" ? value : value * 1000;
        if (Math.round(meters) < 1000) return `${Math.round(meters)} m`;
        if (unit === "meters") {
            return formatDistance({
                value: meters / 1000,
                unit: "kilometers",
            });
        }
    }
    return `${Number(value.toFixed(value < 10 ? 2 : 1))} ${UNIT_LABELS[unit]}`;
};
