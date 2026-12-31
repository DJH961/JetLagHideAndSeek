import {
    Blend,
    CloudSun,
    type LucideIcon,
    Radar,
    Ruler,
    Thermometer,
    Waypoints,
} from "@/components/icons";
import type { Question } from "@/maps/schema";

export const TYPE_ICONS: Record<Question["id"], LucideIcon> = {
    radius: Radar,
    thermometer: Thermometer,
    tentacles: Waypoints,
    matching: Blend,
    measuring: Ruler,
    weather: CloudSun,
};

export const TypeIcon = ({
    type,
    className = "size-7",
}: {
    type: Question["id"];
    className?: string;
}) => {
    const Icon = TYPE_ICONS[type];
    return <Icon aria-hidden className={`shrink-0 ${className}`} />;
};
