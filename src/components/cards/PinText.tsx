import { Copy, MapPin } from "@/components/icons";
import { formatCoordinates } from "@/components/LatLngPicker";
import { copyCoordinates } from "@/lib/copyCoordinates";

/** Where the pin is, small and within the text. A tap copies it. */
export const PinText = ({
    at,
    label,
}: {
    at: { lat: number; lng: number };
    /** Which of two pins. */
    label?: string;
}) => (
    <button
        type="button"
        title="Copy the coordinates"
        onClick={() => copyCoordinates({ lat: at.lat, lng: at.lng })}
        // The area to tap is larger than the text, without taking room
        className="relative whitespace-nowrap rounded-sm text-xs tabular-nums text-muted-foreground after:absolute after:-inset-x-1.5 after:-inset-y-2.5 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
        <MapPin aria-hidden className="mr-0.5 inline size-3 align-[-2px]" />
        <span className="sr-only">Pin at </span>
        {label && `${label} `}
        {formatCoordinates(at.lat, at.lng)}
        <Copy
            aria-hidden
            className="ml-1 inline size-[11px] align-[-1px] opacity-80"
        />
        <span className="sr-only">, copy</span>
    </button>
);

/** The same as the last line of a card without other facts. */
export const PinLine = ({ at }: { at: { lat: number; lng: number } }) => (
    <p className="text-xs">
        <PinText at={at} />
    </p>
);
