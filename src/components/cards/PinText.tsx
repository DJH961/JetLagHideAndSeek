import { Copy } from "@/components/icons";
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
        className="relative whitespace-nowrap rounded-sm tabular-nums opacity-80 after:absolute after:-inset-x-1.5 after:-inset-y-1 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
    >
        <span className="sr-only">Pin at </span>
        {label && `${label} `}
        {formatCoordinates(at.lat, at.lng)}
        <Copy aria-hidden className="ml-1 inline size-3 align-[-1.5px]" />
        <span className="sr-only">, copy</span>
    </button>
);
