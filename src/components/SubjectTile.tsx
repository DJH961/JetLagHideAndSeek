/** What a question is about, as a tile in the colour of its kind. */
import type { CSSProperties, ReactNode } from "react";

import {
    Check,
    type LucideIcon,
    subjectIcon,
    type SubjectId,
} from "@/components/icons";
import { valueOf } from "@/lib/game/rules";
import type { Kind } from "@/lib/kinds";
import { useQuestionStyle } from "@/lib/useQuestionStyle";
import { cn } from "@/lib/utils";
import type { Question } from "@/maps/schema";

import { divisionOf, placeIcon } from "./PlaceIcon";
import { TYPE_ICONS } from "./TypeIcon";

/** By the `id` of the photo rules. */
const PHOTO_ICONS: Record<string, SubjectId> = {
    "building-station": "fromStation",
    "widest-street": "street",
    tree: "tree",
    "tallest-sightline": "tallest",
    you: "you",
    sky: "sky",
    "tallest-station": "city",
    "trace-street": "trace",
    "two-buildings": "building",
    restaurant: "fork",
    park: "park",
    grocery: "cart",
    worship: "church",
    platform: "line",
    "streets-traced": "traceLong",
    mountain: "mountain",
    water: "water",
    "five-buildings": "buildings",
    "x-sky": "sky",
    "x-street": "street",
    "x-above": "you",
    "x-front": "you",
    "x-below": "you",
    "x-trees": "tree",
    "x-tallest": "tallest",
    "x-tall-building": "city",
    "x-random": "anywhere",
    "x-building": "fromStation",
    "x-widest": "street2",
    "x-platform": "line",
    "x-roundabout": "roundabout",
    "x-coast": "coast",
    "x-water": "water",
    "x-three-buildings": "buildings",
    "x-interior": "metro",
    "x-sports": "field",
    "x-stops": "rail",
    "x-mountain": "mountain",
};

export const METRIC_SUBJECTS: Record<string, SubjectId> = {
    temperature: "temperature",
    humidity: "humidity",
    wind: "wind",
    rain: "rain",
    air: "air",
};

/** The icon of a question of the book; `value` as in the catalog. */
export const entryIcon = (
    { type, value, subject }: { type: Kind; value?: string; subject: string },
    division?: number,
): LucideIcon => {
    if (type === "photo") {
        const id = PHOTO_ICONS[subject.replace(/^photo:/, "")];
        return id ? subjectIcon(id, "photo") : TYPE_ICONS.photo;
    }
    if (type === "weather") {
        const id = METRIC_SUBJECTS[value ?? ""];
        return id ? subjectIcon(id) : TYPE_ICONS.weather;
    }
    return value ? placeIcon(value, type, division) : TYPE_ICONS[type];
};

/** The icon of a question on a card. */
export const questionIcon = ({ id, data }: Question): LucideIcon => {
    const { metric, cat, lat, lng } = data as any;
    return entryIcon(
        { type: id, value: valueOf(data) ?? metric, subject: "" },
        divisionOf({ lat, lng }, cat?.adminLevel),
    );
};

/** A distance on a tile: the unit below its number. */
export const DistanceText = ({ children }: { children: string }) =>
    children.split(" ").map((part) => (
        <span key={part} className="block leading-none">
            {part}
        </span>
    ));

export const SubjectTile = ({
    kind,
    of,
    icon: Icon,
    text,
    asked,
    off,
    onBand,
    className,
}: {
    kind: Kind;
    /** The question or its key, if it may have a colour of its own. */
    of?: Question | number;
    icon?: LucideIcon;
    /** In place of the icon, such as a distance. */
    text?: ReactNode;
    /** Striped: asked before, or no longer to be asked. */
    asked?: boolean;
    /** Cannot be asked at all. */
    off?: boolean;
    /** On a band in the same colour: a little darker than it. */
    onBand?: boolean;
    /** With its size. */
    className?: string;
}) => {
    const { fill, ink, icon } = useQuestionStyle(kind, of);
    return (
        <span
            aria-hidden
            className={cn(
                "flex shrink-0 items-center justify-center rounded text-center",
                asked && "stripes text-foreground",
                off && "opacity-50",
                text && "font-clock leading-none",
                className,
            )}
            style={
                asked
                    ? ({ "--kind": fill } as CSSProperties)
                    : {
                          backgroundColor: onBand
                              ? `color-mix(in srgb, ${fill} 80%, #000)`
                              : fill,
                          color: text ? ink : icon,
                      }
            }
        >
            {text ? (
                <span
                    className={cn(
                        asked &&
                            "[text-shadow:0_0_3px_hsl(var(--background)),0_0_3px_hsl(var(--background)),0_0_3px_hsl(var(--background))]",
                    )}
                >
                    {text}
                </span>
            ) : (
                Icon && <Icon className="size-[80%]" />
            )}
        </span>
    );
};

/** A question to choose: a large tile, its name and what there is to know. */
export const TileButton = ({
    kind,
    icon,
    text,
    name,
    label,
    note,
    off,
    selected,
    disabled,
    expanded,
    onClick,
}: {
    kind: Kind;
    icon?: LucideIcon;
    text?: ReactNode;
    /** Below the tile. */
    name?: string;
    /** For screen readers, where the tile says it all. */
    label?: string;
    /** Such as "Asked, again costs 2x". */
    note?: string | null;
    /** The note says why it cannot be asked here, not that it was asked. */
    off?: boolean;
    selected?: boolean;
    disabled?: boolean;
    expanded?: boolean;
    onClick: () => void;
}) => (
    <button
        type="button"
        aria-pressed={selected}
        aria-expanded={expanded}
        disabled={disabled}
        onClick={onClick}
        className={cn(
            "flex min-w-0 flex-col items-center gap-1 rounded-md pb-1 text-center text-xs leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
            note && !selected && "text-muted-foreground",
        )}
    >
        <span className="relative">
            <SubjectTile
                kind={kind}
                icon={icon}
                text={text}
                asked={!!note && !off && !selected}
                off={off}
                className={cn(
                    "size-[62px] text-xl",
                    selected &&
                        "ring-2 ring-foreground ring-offset-2 ring-offset-background",
                )}
            />
            {selected && (
                <Check
                    aria-hidden
                    className="absolute -right-1.5 -top-1.5 size-5 rounded-full bg-foreground p-0.5 text-background"
                />
            )}
        </span>
        {label && <span className="sr-only">{label}</span>}
        {name && (
            <span
                className={cn(
                    "max-w-full hyphens-auto break-words",
                    selected && "font-semibold",
                )}
            >
                {name}
            </span>
        )}
        {note && <b className="max-w-full break-words">{note}</b>}
    </button>
);

/** Four of them in a row. */
export const TILES = "grid grid-cols-4 gap-x-1 gap-y-2";
