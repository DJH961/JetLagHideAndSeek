/** Opens a place in Google Maps, or the way there. */
import { MapPinned, Route } from "lucide-react";

import { actionClass } from "@/components/hider/styles";
import { type MapsPoint, mapsPointUrl, mapsRouteUrl } from "@/lib/googleMaps";
import { cn } from "@/lib/utils";

export const GoogleMapsLink = ({
    at,
    route,
    name,
    label = route ? "Route" : "Google Maps",
    className,
}: {
    at: MapsPoint;
    /** The way there by public transport instead of the place. */
    route?: boolean;
    /** What is there, for screen readers. */
    name?: string;
    label?: string;
    className?: string;
}) => {
    const Icon = route ? Route : MapPinned;
    return (
        <a
            href={route ? mapsRouteUrl(at) : mapsPointUrl(at)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={
                name
                    ? `${name}: ${route ? "route in" : "open in"} Google Maps`
                    : route
                      ? "Route in Google Maps"
                      : undefined
            }
            className={cn(actionClass, className)}
        >
            <Icon aria-hidden className="size-4 shrink-0" />
            {label}
        </a>
    );
};
