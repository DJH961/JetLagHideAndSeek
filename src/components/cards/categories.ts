import { persistentAtom } from "@nanostores/persistent";

import type { PlaceValue } from "@/components/PlaceIcon";

export type CategoryKind = "matching" | "measuring" | "tentacles";

export type CategoryGroup =
    | "Transit"
    | "Administrative divisions"
    | "Natural"
    | "Places of interest"
    | "Public utilities"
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

/** Names and groups as in the rulebook. */
const PLACES: [CategoryGroup, PlaceValue, string, string][] = [
    ["Natural", "peak", "Mountain", "Mountains"],
    ["Natural", "park", "Park", "Parks"],
    ["Places of interest", "theme_park", "Amusement park", "Amusement parks"],
    ["Places of interest", "zoo", "Zoo", "Zoos"],
    ["Places of interest", "aquarium", "Aquarium", "Aquariums"],
    ["Places of interest", "golf_course", "Golf course", "Golf courses"],
    ["Places of interest", "museum", "Museum", "Museums"],
    ["Places of interest", "cinema", "Movie theater", "Movie theaters"],
    ["Public utilities", "hospital", "Hospital", "Hospitals"],
    ["Public utilities", "library", "Library", "Libraries"],
    [
        "Public utilities",
        "consulate",
        "Foreign consulate",
        "Foreign consulates",
    ],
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
const inZone = PLACES.map(([group, value, name]) =>
    category(group, `${value}-full`, name, `Nearest ${name.toLowerCase()}`),
);

/** Large game: only rules out hiding zones. */
const perStation = PLACES.map(([, value, name]) =>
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
        category(
            "Transit",
            "airport",
            "Commercial airport",
            "Nearest commercial airport",
        ),
        category(
            "Places of interest",
            "major-city",
            "Major city",
            "Nearest major city",
        ),
        ...inZone,
        category(
            "Administrative divisions",
            "zone",
            "Division",
            "Same division",
        ),
        category(
            "Administrative divisions",
            "letter-zone",
            "Division's first letter",
            "Division's first letter",
        ),
        category("Transit", "same-line", "Transit line", "Transit line"),
        category(
            "Transit",
            "same-line-group",
            "Line family, 10–19",
            "Line family",
        ),
        category("Transit", "same-mode", "Transit type", "Transit type"),
        category(
            "Transit",
            "same-first-letter-station",
            "Station name's first letter",
            "Station name's first letter",
        ),
        category(
            "Transit",
            "same-length-station",
            "Station name's length",
            "Station name's length",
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
        category(
            "Transit",
            "airport",
            "Commercial airport",
            "Nearest commercial airport",
        ),
        category(
            "Places of interest",
            "city",
            "Major city",
            "Nearest major city",
        ),
        ...inZone,
        category("Natural", "coastline", "Coastline", "Distance to coastline"),
        category(
            "Administrative divisions",
            "admin-measure",
            "Division border",
            "Distance to division border",
        ),
        category(
            "Transit",
            "highspeed-measure-shinkansen",
            "High-speed train line",
            "Distance to high-speed train line",
        ),
        category(
            "Transit",
            "rail-measure",
            "Rail station",
            "Nearest rail station",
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
        ...PLACES.filter(([, value]) => TENTACLE_TYPES.includes(value)).map(
            ([group, value, , plural]) =>
                category(group, value, plural, plural),
        ),
        category("Custom", "custom", "Custom places", "Custom places"),
    ],
};

/** Replaced by "Transit line"; still shown on older questions. */
export const OLD_CATEGORIES = ["same-train-line"];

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
