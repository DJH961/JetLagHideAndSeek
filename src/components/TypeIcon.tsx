import { type LucideIcon, subjectIcon } from "@/components/icons";
import type { Kind } from "@/lib/kinds";

export const TYPE_ICONS: Record<Kind, LucideIcon> = {
    radius: subjectIcon("radar"),
    thermometer: subjectIcon("thermometer"),
    tentacles: subjectIcon("tentacles"),
    matching: subjectIcon("matching"),
    measuring: subjectIcon("measuring"),
    weather: subjectIcon("weather"),
    photo: subjectIcon("photo"),
};

export const TypeIcon = ({
    type,
    className = "size-7",
}: {
    type: Kind;
    className?: string;
}) => {
    const Icon = TYPE_ICONS[type];
    return <Icon aria-hidden className={`shrink-0 ${className}`} />;
};
