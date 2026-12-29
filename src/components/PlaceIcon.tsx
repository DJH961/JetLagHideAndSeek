import {
    Building2,
    BusFront,
    CaseSensitive,
    Clapperboard,
    Earth,
    Fence,
    FerrisWheel,
    Fish,
    Flag,
    Hospital,
    Landmark,
    LandPlot,
    LetterText,
    Library,
    ListOrdered,
    type LucideIcon,
    Map,
    MapPin,
    MapPinPlus,
    Mountain,
    MountainSnow,
    MoveHorizontal,
    MoveVertical,
    PawPrint,
    Plane,
    Route,
    Sandwich,
    Sprout,
    SquareDashed,
    Stamp,
    Store,
    TrainFront,
    TrainTrack,
    TramFront,
    Trees,
    Waves,
} from "lucide-react";

import type {
    MatchingQuestion,
    MeasuringQuestion,
    TentacleQuestion,
} from "@/maps/schema";

/** Every option of the matching, measuring and tentacle selectors. */
export type PlaceValue =
    | MatchingQuestion["type"]
    | MeasuringQuestion["type"]
    | TentacleQuestion["locationType"];

/** Variants against the whole area share the icon of the station-only one. */
type Base<T> = T extends `${infer B}-full` ? B : T;

const PLACE_ICONS: Record<Base<PlaceValue>, LucideIcon> = {
    airport: Plane,
    "major-city": Building2,
    city: Building2,
    zone: Map,
    "letter-zone": LetterText,
    "admin-measure": Fence,
    coastline: Waves,
    "highspeed-measure-shinkansen": TrainTrack,
    "rail-measure": TrainFront,
    "same-train-line": Route,
    "same-line": BusFront,
    "same-line-group": ListOrdered,
    "same-mode": TramFront,
    "same-first-letter-station": CaseSensitive,
    "same-length-station": MoveHorizontal,
    museum: Landmark,
    hospital: Hospital,
    cinema: Clapperboard,
    library: Library,
    park: Trees,
    golf_course: LandPlot,
    zoo: PawPrint,
    aquarium: Fish,
    theme_park: FerrisWheel,
    peak: Mountain,
    "zoo-aquarium": PawPrint,
    "foreign-country": Flag,
    landmass: Earth,
    elevation: MountainSnow,
    ecoregion: Sprout,
    sea: Waves,
    "degree-lat": MoveVertical,
    "degree-lng": MoveHorizontal,
    consulate: Stamp,
    mcdonalds: Sandwich,
    seven11: Store,
    "custom-zone": SquareDashed,
    "custom-points": MapPin,
    "custom-measure": MapPinPlus,
    custom: MapPinPlus,
};

export const PlaceIcon = ({
    value,
    className = "size-5",
}: {
    value: PlaceValue;
    className?: string;
}) => {
    const Icon = PLACE_ICONS[value.replace(/-full$/, "") as Base<PlaceValue>];
    return <Icon aria-hidden className={`shrink-0 ${className}`} />;
};
