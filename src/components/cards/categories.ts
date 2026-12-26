import { persistentAtom } from "@nanostores/persistent";
import {
    Building2,
    CaseSensitive,
    Clapperboard,
    FerrisWheel,
    Fish,
    Flag,
    Hospital,
    Landmark,
    LandPlot,
    Library,
    type LucideIcon,
    Map,
    MapPin,
    Milestone,
    Mountain,
    PawPrint,
    Plane,
    Ruler,
    Sandwich,
    SquareDashed,
    Store,
    TrainFront,
    TrainTrack,
    Trees,
    Waves,
} from "lucide-react";

export type CategoryKind = "matching" | "measuring" | "tentacles";

export type CategoryGroup =
    | "Places"
    | "Areas and borders"
    | "Transport"
    | "Only narrows stations"
    | "Custom";

export interface Category {
    value: string;
    /** Short name in the grid. */
    name: string;
    /** What the card asks. */
    line: string;
    Icon: LucideIcon;
    group: CategoryGroup;
}

const PLACES: [string, string, string, LucideIcon][] = [
    ["museum", "Museum", "Museums", Landmark],
    ["library", "Library", "Libraries", Library],
    ["cinema", "Cinema", "Cinemas", Clapperboard],
    ["hospital", "Hospital", "Hospitals", Hospital],
    ["park", "Park", "Parks", Trees],
    ["zoo", "Zoo", "Zoos", PawPrint],
    ["aquarium", "Aquarium", "Aquariums", Fish],
    ["theme_park", "Theme park", "Theme parks", FerrisWheel],
    ["golf_course", "Golf course", "Golf courses", LandPlot],
    ["peak", "Mountain", "Mountains", Mountain],
    ["consulate", "Consulate", "Consulates", Flag],
];

const category = (
    group: CategoryGroup,
    value: string,
    name: string,
    line: string,
    Icon: LucideIcon,
): Category => ({ group, value, name, line, Icon });

/** Against every place in the game area (small and medium games). */
const inZone = PLACES.map(([value, name, , Icon]) =>
    category(
        "Places",
        `${value}-full`,
        name,
        `Nearest ${name.toLowerCase()}`,
        Icon,
    ),
);

/** Large game: only rules out hiding zones. */
const perStation = PLACES.map(([value, name, , Icon]) =>
    category(
        "Only narrows stations",
        value,
        name,
        `Nearest ${name.toLowerCase()} (stations only)`,
        Icon,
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
        category("Places", "airport", "Airport", "Nearest airport", Plane),
        category(
            "Places",
            "major-city",
            "Major city",
            "Nearest major city",
            Building2,
        ),
        ...inZone,
        category("Areas and borders", "zone", "Admin zone", "Same zone", Map),
        category(
            "Areas and borders",
            "letter-zone",
            "Zone letter",
            "Zone's first letter",
            CaseSensitive,
        ),
        category(
            "Only narrows stations",
            "same-first-letter-station",
            "Station letter",
            "Station's first letter",
            CaseSensitive,
        ),
        category(
            "Only narrows stations",
            "same-length-station",
            "Name length",
            "Station name length",
            Ruler,
        ),
        category(
            "Only narrows stations",
            "same-train-line",
            "Train line",
            "Same train line",
            TrainTrack,
        ),
        ...perStation,
        category(
            "Custom",
            "custom-zone",
            "Custom zones",
            "Custom zones",
            SquareDashed,
        ),
        category(
            "Custom",
            "custom-points",
            "Custom points",
            "Nearest custom point",
            MapPin,
        ),
    ],
    measuring: [
        category("Places", "airport", "Airport", "Nearest airport", Plane),
        category(
            "Places",
            "city",
            "Major city",
            "Nearest major city",
            Building2,
        ),
        ...inZone,
        category(
            "Areas and borders",
            "coastline",
            "Coastline",
            "Distance to coastline",
            Waves,
        ),
        category(
            "Areas and borders",
            "admin-measure",
            "Admin border",
            "Distance to admin border",
            Milestone,
        ),
        category(
            "Transport",
            "highspeed-measure-shinkansen",
            "High-speed rail",
            "Distance to high-speed rail",
            TrainTrack,
        ),
        category(
            "Only narrows stations",
            "rail-measure",
            "Train station",
            "Nearest train station",
            TrainFront,
        ),
        ...perStation,
        category(
            "Only narrows stations",
            "mcdonalds",
            "McDonald's",
            "Nearest McDonald's",
            Sandwich,
        ),
        category(
            "Only narrows stations",
            "seven11",
            "7-Eleven",
            "Nearest 7-Eleven",
            Store,
        ),
        category(
            "Custom",
            "custom-measure",
            "Custom places",
            "Nearest custom item",
            MapPin,
        ),
    ],
    tentacles: [
        ...PLACES.filter(([value]) => TENTACLE_TYPES.includes(value)).map(
            ([value, , plural, Icon]) =>
                category("Places", value, plural, plural, Icon),
        ),
        category("Custom", "custom", "Custom places", "Custom places", MapPin),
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
