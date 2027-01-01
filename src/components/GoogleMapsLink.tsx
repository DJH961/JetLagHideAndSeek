/** A small icon which opens a place in Google Maps, or the way there. */
import { MapPinned, Route } from "@/components/icons";
import { type MapsPoint, mapsPointUrl, mapsRouteUrl } from "@/lib/googleMaps";
import { cn } from "@/lib/utils";

/** An extra beside a name, not a button of its own. */
export const smallIconClass =
    "inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export const GoogleMapsLink = ({
    at,
    route,
    name,
    className,
}: {
    at: MapsPoint;
    /** The way there by public transport instead of the place. */
    route?: boolean;
    /** What is there, for screen readers. */
    name: string;
    className?: string;
}) => {
    const Icon = route ? Route : MapPinned;
    const label = `${name}: ${route ? "route in" : "open in"} Google Maps`;
    return (
        <a
            href={route ? mapsRouteUrl(at) : mapsPointUrl(at)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={label}
            title={label}
            className={cn(smallIconClass, className)}
        >
            <Icon aria-hidden className="size-4 shrink-0" />
        </a>
    );
};
