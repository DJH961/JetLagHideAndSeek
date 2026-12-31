import {
    ArrowUpFromLine,
    Beer,
    Building2,
    BusFront,
    CaseSensitive,
    Castle,
    Clapperboard,
    Croissant,
    Droplets,
    Fence,
    FerrisWheel,
    Fish,
    Flag,
    Globe,
    Hospital,
    IceCreamCone,
    Landmark,
    LandPlot,
    LetterText,
    Library,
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
    Ship,
    ShoppingCart,
    Signpost,
    Sprout,
    SquareDashed,
    Stamp,
    Store,
    TrainFront,
    TrainFrontTunnel,
    TrainTrack,
    TramFront,
    Trees,
    Waves,
    WavesLadder,
} from "lucide-react";

import { localOf, type LocalValue, regionalById } from "@/lib/game/rules";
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

const PLACE_ICONS: Record<Exclude<Base<PlaceValue>, LocalValue>, LucideIcon> = {
    airport: Plane,
    "major-city": Building2,
    city: Building2,
    zone: Map,
    "letter-zone": LetterText,
    "admin-measure": Fence,
    coastline: Waves,
    water: Droplets,
    "sea-level": ArrowUpFromLine,
    landmass: Globe,
    street: Signpost,
    "highspeed-measure-shinkansen": TrainTrack,
    "rail-measure": TrainFront,
    "same-train-line": Route,
    "same-line": BusFront,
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
    metro: TrainFrontTunnel,
    peak: Mountain,
    "zoo-aquarium": PawPrint,
    "foreign-country": Flag,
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
    local: MapPin,
};

/** Of regional questions, by the key of their places; else a plain pin. */
const SET_ICONS: Record<string, LucideIcon> = {
    doner: Sandwich,
    bakery: Croissant,
    icecream: IceCreamCone,
    aldi: ShoppingCart,
    castle: Castle,
    brewery: Beer,
    pier: Ship,
    bathing: WavesLadder,
    shore: Waves,
};

const iconOf = (value: PlaceValue) => {
    const local = localOf(value);
    if (local === undefined) {
        return PLACE_ICONS[
            value.replace(/-full$/, "") as keyof typeof PLACE_ICONS
        ];
    }
    const question = regionalById(local)?.question;
    return question?.about === "ending"
        ? LetterText
        : (SET_ICONS[question?.set ?? ""] ?? MapPin);
};

export const PlaceIcon = ({
    value,
    className = "size-5",
}: {
    value: PlaceValue;
    className?: string;
}) => {
    const Icon = iconOf(value);
    return <Icon aria-hidden className={`shrink-0 ${className}`} />;
};
