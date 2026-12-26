import { persistentAtom } from "@nanostores/persistent";

import type { PlaceValue } from "@/components/PlaceIcon";

export type CategoryKind = "matching" | "measuring" | "tentacles";

export type CategoryGroup =
    | "Places"
    | "Areas and borders"
    | "Transport"
    | "Only narrows stations"
    | "Custom";

export interface Category {
    value: PlaceValue;
    /** Short name in the grid. */
    name: string;
    /** What the card asks. */
    line: string;
    group: CategoryGroup;
}

const PLACES: [PlaceValue, string, string][] = [
    ["museum", "Museum", "Museums"],
    ["library", "Library", "Libraries"],
    ["cinema", "Cinema", "Cinemas"],
    ["hospital", "Hospital", "Hospitals"],
    ["park", "Park", "Parks"],
    ["zoo", "Zoo", "Zoos"],
    ["aquarium", "Aquarium", "Aquariums"],
    ["theme_park", "Theme park", "Theme parks"],
    ["golf_course", "Golf course", "Golf courses"],
    ["peak", "Mountain", "Mountains"],
    ["consulate", "Consulate", "Consulates"],
];

const category = (
    group: CategoryGroup,
    value: string,
    name: string,
    line: string,
): Category => ({
    group,
    value: value as PlaceValue,
    name,
    line,
});

/** Against every place in the game area (small and medium games). */
const inZone = PLACES.map(([value, name]) =>
    category("Places", `${value}-full`, name, `Nearest ${name.toLowerCase()}`),
);

/** Large game: only rules out hiding zones. */
const perStation = PLACES.map(([value, name]) =>
    category(
        "Only narrows stations",
        value,
        name,
        `Nearest ${name.toLowerCase()} (stations only)`,
    ),
);

const TENTACLE_TYPES = [
    "museum",
    "library",
    "cinema",
    "hospital",
    "zoo",
    "aquarium",
    "theme_park",
];

export const CATEGORIES: Record<CategoryKind, Category[]> = {
    matching: [
        category("Places", "airport", "Airport", "Nearest airport"),
        category("Places", "major-city", "Major city", "Nearest major city"),
        ...inZone,
        category("Areas and borders", "zone", "Admin zone", "Same zone"),
        category(
            "Areas and borders",
            "letter-zone",
            "Zone letter",
            "Zone's first letter",
        ),
        category(
            "Transport",
            "same-line",
            "My line",
            "Can our line reach you?",
        ),
        category(
            "Transport",
            "same-line-group",
            "Lines 10–19, 20–29 …",
            "Can our line group reach you?",
        ),
        category(
            "Transport",
            "same-mode",
            "Train, tram, bus",
            "Same type of transport?",
        ),
        category(
            "Only narrows stations",
            "same-first-letter-station",
            "Station letter",
            "Station's first letter",
        ),
        category(
            "Only narrows stations",
            "same-length-station",
            "Name length",
            "Station name length",
        ),
        category(
            "Only narrows stations",
            "same-train-line",
            "Train line",
            "Same train line",
        ),
        ...perStation,
        category("Custom", "custom-zone", "Custom zones", "Custom zones"),
        category(
            "Custom",
            "custom-points",
            "Custom points",
            "Nearest custom point",
        ),
    ],
    measuring: [
        category("Places", "airport", "Airport", "Nearest airport"),
        category("Places", "city", "Major city", "Nearest major city"),
        ...inZone,
        category(
            "Areas and borders",
            "coastline",
            "Coastline",
            "Distance to coastline",
        ),
        category(
            "Areas and borders",
            "admin-measure",
            "Admin border",
            "Distance to admin border",
        ),
        category(
            "Transport",
            "highspeed-measure-shinkansen",
            "High-speed rail",
            "Distance to high-speed rail",
        ),
        category(
            "Only narrows stations",
            "rail-measure",
            "Train station",
            "Nearest train station",
        ),
        ...perStation,
        category(
            "Only narrows stations",
            "mcdonalds",
            "McDonald's",
            "Nearest McDonald's",
        ),
        category(
            "Only narrows stations",
            "seven11",
            "7-Eleven",
            "Nearest 7-Eleven",
        ),
        category(
            "Custom",
            "custom-measure",
            "Custom places",
            "Nearest custom item",
        ),
    ],
    tentacles: [
        ...PLACES.filter(([value]) => TENTACLE_TYPES.includes(value)).map(
            ([value, , plural]) => category("Places", value, plural, plural),
        ),
        category("Custom", "custom", "Custom places", "Custom places"),
    ],
};

export const findCategory = (kind: CategoryKind, value: string) =>
    CATEGORIES[kind].find((x) => x.value === value)!;

/** The last four categories used of each kind, newest first. */
export const recentCategories = persistentAtom<
    Partial<Record<CategoryKind, string[]>>
>("recentCategories", {}, { encode: JSON.stringify, decode: JSON.parse });

export const rememberCategory = (kind: CategoryKind, value: string) => {
    const all = recentCategories.get();
    recentCategories.set({
        ...all,
        [kind]: [value, ...(all[kind] ?? []).filter((x) => x !== value)].slice(
            0,
            4,
        ),
    });
};
