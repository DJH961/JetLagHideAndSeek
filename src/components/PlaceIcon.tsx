import {
    type LucideIcon,
    MapPin,
    subjectIcon,
    type SubjectId,
} from "@/components/icons";
import { REGIONAL_ICONS } from "@/components/regionalIcons";
import { levelsAt } from "@/lib/areas";
import { localOf, type LocalValue, regionalById } from "@/lib/game/rules";
import type { Kind } from "@/lib/kinds";
import type {
    MatchingQuestion,
    MeasuringQuestion,
    TentacleQuestion,
} from "@/maps/schema";

/** Every option of the matching, measuring and tentacle selectors. */
export type PlaceValue =
    | MatchingQuestion["type"]
    | MeasuringQuestion["type"]
    | TentacleQuestion["locationType"]
    | LocalValue;

/** Variants against the whole area share the icon of the station-only one. */
type Base<T> = T extends `${infer B}-full` ? B : T;

const PLACE_ICONS: Record<Exclude<Base<PlaceValue>, LocalValue>, SubjectId> = {
    airport: "airport",
    "major-city": "city",
    city: "city",
    zone: "region",
    "letter-zone": "divLetter",
    "admin-measure": "region",
    coastline: "coast",
    water: "water",
    "sea-level": "sealevel",
    landmass: "landmass",
    street: "street",
    "highspeed-measure-shinkansen": "rail",
    "rail-measure": "station",
    "same-train-line": "line",
    "same-line": "line",
    "same-mode": "metro",
    "same-first-letter-station": "stationName",
    "same-length-station": "length",
    museum: "museum",
    hospital: "hospital",
    cinema: "cinema",
    library: "library",
    park: "park",
    golf_course: "golf",
    zoo: "zoo",
    aquarium: "aquarium",
    theme_park: "themepark",
    metro: "metro",
    peak: "mountain",
    "zoo-aquarium": "zooAquarium",
    "foreign-country": "foreign",
    elevation: "elevation",
    ecoregion: "ecoregion",
    sea: "sea",
    "degree-lat": "lat",
    "degree-lng": "lng",
    consulate: "consulate",
    mcdonalds: "burger",
    seven11: "shop",
    "custom-zone": "customZone",
    "custom-points": "customPoint",
    "custom-measure": "customPlaces",
    custom: "customPlaces",
    local: "customPoint",
};

const regionalIcon = (local: string) => {
    const question = regionalById(local)?.question;
    const key = question?.about === "ending" ? "ending" : question?.set;
    // A plain pin for places without a drawing
    return REGIONAL_ICONS[key ?? ""] ?? MapPin;
};

/** Where the kinds of zone are known: 1 for the largest, and so on. */
export const divisionOf = (
    at: { lat: number; lng: number } | undefined,
    level: number | undefined,
) =>
    1 +
    ((at && levelsAt(at.lat, at.lng)?.findIndex((x) => x.level === level)) ??
        -1);

const NUMBERED: Record<number, SubjectId> = {
    1: "div1",
    2: "div2",
    3: "div3",
    4: "div4",
};

/** `division` as `divisionOf` tells it; 0 for no number. */
export const placeIcon = (
    value: string,
    kind?: Kind,
    division = 0,
): LucideIcon => {
    const local = localOf(value);
    if (local !== undefined) return regionalIcon(local);
    const id =
        PLACE_ICONS[value.replace(/-full$/, "") as keyof typeof PLACE_ICONS] ??
        "customPoint";
    return subjectIcon(
        id === "region" ? (NUMBERED[division] ?? id) : id,
        // Its drawing has a pin already
        kind === "measuring" && id !== "customPlaces" ? "measuring" : undefined,
    );
};

export const PlaceIcon = ({
    value,
    kind,
    division,
    className = "size-5",
}: {
    value: PlaceValue;
    /** Measuring questions have a pin beside the place. */
    kind?: Kind;
    division?: number;
    className?: string;
}) => {
    const Icon = placeIcon(value, kind, division);
    return <Icon aria-hidden className={`shrink-0 ${className}`} />;
};
