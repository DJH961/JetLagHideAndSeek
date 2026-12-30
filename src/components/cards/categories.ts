import { persistentAtom } from "@nanostores/persistent";

import type { PlaceValue } from "@/components/PlaceIcon";
import { zoneNoun } from "@/lib/areas";
import { isSingleOn, SINGLES } from "@/lib/game/expertParts";
import type { HouseRules } from "@/lib/game/model";
import { hasExtras, isExtra } from "@/lib/game/rules";

export type CategoryKind = "matching" | "measuring" | "tentacles";

export type CategoryGroup =
    | "Transit"
    | "Administrative divisions"
    | "Coordinates"
    | "Natural"
    | "Places of interest"
    | "Public utilities"
    | "Old"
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
/** Doubles of the places above; kept only for questions saved with them. */
const perStation = PLACES.map(([, value, name]) =>
    category(
        "Old",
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
        category(
            "Coordinates",
            "elevation",
            "Elevation",
            "Same elevation band",
        ),
        category("Natural", "landmass", "Landmass", "Same landmass"),
        category("Natural", "ecoregion", "Ecoregion", "Same ecoregion"),
        category("Natural", "sea", "Sea or ocean", "Nearest sea or ocean"),
        category(
            "Administrative divisions",
            "foreign-country",
            "Foreign country",
            "Nearest foreign country",
        ),
        category(
            "Coordinates",
            "degree-lat",
            "Degree of latitude",
            "Same degree of latitude",
        ),
        category(
            "Coordinates",
            "degree-lng",
            "Degree of longitude",
            "Same degree of longitude",
        ),
        category(
            "Places of interest",
            "zoo-aquarium-full",
            "Zoo or aquarium",
            "Nearest zoo or aquarium",
        ),
        category(
            "Transit",
            "street",
            "Street or path",
            "Nearest street or path",
        ),
        category("Transit", "same-line", "Transit line", "Transit line"),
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
        category("Old", "same-train-line", "Train line", "Same train line"),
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
        category("Natural", "water", "Body of water", "Nearest body of water"),
        category("Natural", "sea-level", "Sea level", "Height to sea level"),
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
            "Places of interest",
            "mcdonalds",
            "McDonald's",
            "Nearest McDonald's",
        ),
        category(
            "Places of interest",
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
        category("Transit", "metro", "Metro lines", "Metro lines"),
        ...PLACES.filter(([, value]) => TENTACLE_TYPES.includes(value)).map(
            ([group, value, , plural]) =>
                category(group, value, plural, plural),
        ),
        category("Custom", "custom", "Custom places", "Custom places"),
    ],
};

/** The matching questions of expert mode. */
const EXPERT = new Set<string>([
    "elevation",
    "landmass",
    "ecoregion",
    "sea",
    "foreign-country",
    "airport",
    "same-line",
    "zone",
    "degree-lat",
    "degree-lng",
    "major-city",
    "park-full",
    "zoo-aquarium-full",
    "golf_course-full",
    "museum-full",
    "cinema-full",
    "hospital-full",
    "library-full",
]);

type CategoryRules = Pick<
    HouseRules,
    "xBook" | "xWeather" | "picks" | "extras"
>;

/** What can be asked of a kind; old doubles and what is not in play left out. */
export const categoriesOf = (kind: CategoryKind, rules: CategoryRules = {}) =>
    CATEGORIES[kind].filter(({ group, value }) => {
        if (group === "Old") return false;
        if (kind === "matching") {
            const subject = `matching:${value}`;
            if (SINGLES.some((x) => x.subject === subject)) {
                return isSingleOn(subject, rules);
            }
            // The expert list is complete, whatever the show asks besides
            if (rules.xBook) return group === "Custom" || EXPERT.has(value);
        }
        return hasExtras(rules) || !isExtra(kind, value);
    });

export const findCategory = (kind: CategoryKind, value: string) =>
    CATEGORIES[kind].find((x) => x.value === value)!;

/** What the card asks, with the kind of zone by name: "Same commune". */
export const askedLine = (
    kind: CategoryKind,
    data: { type: string; lat?: number; lng?: number; cat?: any },
): string | undefined => {
    const line = findCategory(kind, data.type)?.line;
    if (!["zone", "letter-zone", "admin-measure"].includes(data.type)) {
        return line;
    }
    const noun = zoneNoun(data.lat!, data.lng!, data.cat?.adminLevel ?? 4);
    if (data.type === "zone") return `Same ${noun}`;
    if (data.type === "admin-measure") return `Distance to ${noun} border`;
    return `First letter of the ${noun}`;
};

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
