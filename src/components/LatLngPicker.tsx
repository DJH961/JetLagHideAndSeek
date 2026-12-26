import { useStore } from "@nanostores/react";
import {
    ClipboardCopyIcon,
    ClipboardPasteIcon,
    EditIcon,
    LocateIcon,
} from "lucide-react";
import { OpenLocationCode } from "open-location-code";
import { useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDebounce } from "@/hooks/useDebounce";
import { colorblindMode } from "@/lib/appearance";
import { allowGooglePlusCodes } from "@/lib/context";
import { parseCoordinates } from "@/lib/parseCoordinates";
import { pinStyle } from "@/lib/questionStyle";
import { cn } from "@/lib/utils";
import { determineName, geocode, ICON_COLORS } from "@/maps/api";

import { NumberInput } from "./cards/NumberInput";
import { BUTTON, BUTTON_SELECTED } from "./cards/shared";
import { PatternFill } from "./PatternFill";
import { Button } from "./ui/button";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "./ui/command";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "./ui/dialog";
import { Separator } from "./ui/separator";
import { SidebarMenuItem } from "./ui/sidebar-l";

const GPS_ERRORS: Record<number, string> = {
    1: "Location access denied. Allow it in your browser settings.",
    2: "Location unavailable. Check that GPS is turned on.",
    3: "Timed out while fetching your location. Try again.",
};

const LatLngEditForm = ({
    latitude,
    longitude,
    onChange,
    disabled,
}: {
    latitude: number;
    longitude: number;
    onChange: (lat: number | null, lng: number | null) => void;
    disabled?: boolean;
}) => {
    const [inputValue, setInputValue] = useState("");
    const debouncedValue = useDebounce<string>(inputValue);
    const [results, setResults] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);
    const $allowGooglePlusCodes = useStore(allowGooglePlusCodes);
    const googlePlusCodesRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        let outdated = false;
        setError(false);
        setResults([]);
        setLoading(debouncedValue !== "");
        if (debouncedValue !== "") {
            geocode(debouncedValue, "en", false)
                .then((x) => {
                    if (outdated) return;
                    setResults(x);
                    setLoading(false);
                })
                .catch(() => {
                    if (outdated) return;
                    setError(true);
                    setLoading(false);
                });
        }
        return () => {
            outdated = true;
        };
    }, [debouncedValue]);

    const _latlngLabels = results.map((r) => determineName(r));
    const _latlngLabelCounts: Record<string, number> = {};
    _latlngLabels.forEach((l) => {
        _latlngLabelCounts[l] = (_latlngLabelCounts[l] || 0) + 1;
    });
    const _latlngLabelByKey: Record<string, string> = {};
    const _latlngOcc: Record<string, number> = {};
    results.forEach((r) => {
        const key = `${r.properties.osm_id}${r.properties.name}`;
        const lbl = determineName(r);
        const idx = (_latlngOcc[lbl] = (_latlngOcc[lbl] || 0) + 1);
        _latlngLabelByKey[key] =
            _latlngLabelCounts[lbl] > 1 ? `${lbl} (${idx})` : lbl;
    });

    return (
        <>
            <Command shouldFilter={false}>
                <CommandInput
                    placeholder="Search place..."
                    onKeyUp={(x) => setInputValue(x.currentTarget.value)}
                    disabled={disabled}
                />
                <CommandList>
                    <CommandEmpty>
                        {loading
                            ? "Loading..."
                            : error
                              ? "Error loading places."
                              : "No locations found."}
                    </CommandEmpty>
                    <CommandGroup>
                        {results.map((result) => (
                            <CommandItem
                                key={`${result.properties.osm_id}${result.properties.name}`}
                                onSelect={() => {
                                    const coords = result.geometry.coordinates;
                                    onChange(coords[0], coords[1]);
                                }}
                                className="cursor-pointer"
                            >
                                {(() => {
                                    const _key = `${result.properties.osm_id}${result.properties.name}`;
                                    return (
                                        _latlngLabelByKey[_key] ||
                                        determineName(result)
                                    );
                                })()}
                            </CommandItem>
                        ))}
                    </CommandGroup>
                </CommandList>
            </Command>
            <div className="flex gap-2 items-center">
                <Label className="min-w-16">Latitude</Label>
                <NumberInput
                    value={Math.abs(latitude)}
                    min={0}
                    max={90}
                    onChange={(value) =>
                        onChange(
                            value * (latitude !== 0 ? Math.sign(latitude) : -1),
                            null,
                        )
                    }
                    disabled={disabled}
                />
                <Button
                    variant="outline"
                    onClick={() => onChange(-latitude, null)}
                    disabled={disabled}
                >
                    {latitude > 0 ? "N" : "S"}
                </Button>
            </div>
            <div className="flex gap-2 items-center">
                <Label className="min-w-16">Longitude</Label>
                <NumberInput
                    value={Math.abs(longitude)}
                    min={0}
                    max={180}
                    onChange={(value) =>
                        onChange(
                            null,
                            value *
                                (longitude !== 0 ? Math.sign(longitude) : -1),
                        )
                    }
                    disabled={disabled}
                />
                <Button
                    variant="outline"
                    onClick={() => onChange(null, -longitude)}
                    disabled={disabled}
                >
                    {longitude > 0 ? "E" : "W"}
                </Button>
            </div>

            {$allowGooglePlusCodes && (
                <>
                    <Separator />

                    <div className="flex gap-2 items-center">
                        <Label className="min-w-32">Google Plus Code</Label>
                        <Input
                            type="text"
                            disabled={disabled}
                            ref={googlePlusCodesRef}
                            placeholder="i.e., Q9CM+3P Narita, Chiba, Japan"
                        />
                        <Button
                            variant="secondary"
                            onClick={async () => {
                                if (!googlePlusCodesRef.current) return;
                                const code =
                                    googlePlusCodesRef.current.value.trim();
                                if (code === "") return;

                                const olc =
                                    new OpenLocationCode() as typeof OpenLocationCode;

                                let codeBase = code.split(" ")[0];

                                if (!olc.isValid(codeBase)) {
                                    toast.error("Invalid Google Plus code");
                                    return;
                                }

                                if (olc.isShort(codeBase)) {
                                    const location = code.split(" ")[1];

                                    setLoading(true);

                                    const geo = await geocode(
                                        location,
                                        "en",
                                        false,
                                    ).catch(() => []);

                                    if (geo.length === 0) {
                                        toast.error(
                                            "Could not resolve location for short code",
                                        );
                                        setLoading(false);
                                        return;
                                    }

                                    const center = geo[0].geometry.coordinates;

                                    codeBase = olc.recoverNearest(
                                        codeBase,
                                        center[0],
                                        center[1],
                                    );

                                    setLoading(false);
                                }

                                const coordinates = olc.decode(codeBase);

                                onChange(
                                    coordinates.latitudeCenter,
                                    coordinates.longitudeCenter,
                                );
                            }}
                            disabled={disabled}
                        >
                            Import
                        </Button>
                    </div>
                </>
            )}
        </>
    );
};

/** One of the equal parts of the location strip. */
const SEGMENT =
    "flex min-h-11 flex-col items-center justify-center text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export const formatCoordinates = (latitude: number, longitude: number) =>
    `${Math.abs(latitude).toFixed(5)}° ${latitude > 0 ? "N" : "S"}, ${Math.abs(longitude).toFixed(5)}° ${longitude > 0 ? "E" : "W"}`;

export const LatitudeLongitude = ({
    latitude,
    longitude,
    onChange,
    label = "Location",
    colorName,
    children,
    disabled,
    inlineEdit = false,
    banded = false,
}: {
    latitude: number;
    longitude: number;
    onChange: (lat: number | null, lng: number | null) => void;
    label?: string;
    colorName?: keyof typeof ICON_COLORS;
    className?: string;
    children?: React.ReactNode;
    disabled?: boolean;
    inlineEdit?: boolean;
    /** Draws its own band in `colorName`, for questions with two pins. */
    banded?: boolean;
}) => {
    const colorblind = useStore(colorblindMode);
    const style = colorName ? pinStyle(colorName, colorblind) : null;

    // Only this picker waits; `onChange` targets the question it was made for,
    // so a late result still lands there after re-renders.
    const [locating, setLocating] = useState(false);
    const [pasting, setPasting] = useState(false);
    const [pasteText, setPasteText] = useState<string | null>(null);
    const request = useRef(0);

    const change = (lat: number | null, lng: number | null) => {
        request.current++; // A newer change beats a pending GPS or paste
        setLocating(false);
        setPasting(false);
        onChange(lat, lng);
    };

    const locate = () => {
        if (!navigator?.geolocation) {
            toast.error("Geolocation is not supported by this browser.");
            return;
        }
        const id = ++request.current;
        setPasting(false);
        setLocating(true);
        navigator.geolocation.getCurrentPosition(
            (position) => {
                if (id !== request.current) return;
                setLocating(false);
                onChange(position.coords.latitude, position.coords.longitude);
            },
            (error) => {
                if (id !== request.current) return;
                setLocating(false);
                toast.error(
                    GPS_ERRORS[error.code] ?? "Could not fetch location.",
                );
            },
            { maximumAge: 0, enableHighAccuracy: true, timeout: 15000 },
        );
    };

    const applyText = (text: string) => {
        const coords = parseCoordinates(text);
        if (!coords) {
            toast.error("No valid coordinates found.");
            return;
        }
        setPasteText(null);
        change(coords.lat, coords.lng);
    };

    const paste = async () => {
        const id = ++request.current;
        setLocating(false);
        setPasting(true);
        let text: string;
        try {
            text = await navigator.clipboard.readText();
        } catch {
            if (id !== request.current) return;
            setPasting(false);
            setPasteText("");
            return;
        }
        if (id !== request.current) return;
        setPasting(false);
        applyText(text);
    };

    const spinner = (
        <span
            aria-label="Loading"
            className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
    );

    const copy = () => {
        if (!navigator?.clipboard) {
            toast.error("Clipboard API not supported in your browser");
            return;
        }
        toast.promise(
            navigator.clipboard.writeText(
                `${Math.abs(latitude)}°${latitude > 0 ? "N" : "S"}, ${Math.abs(
                    longitude,
                )}°${longitude > 0 ? "E" : "W"}`,
            ),
            {
                pending: "Writing to clipboard...",
                success: "Coordinates copied!",
                error: "An error occurred while copying",
            },
            { autoClose: 1000 },
        );
    };

    const action = (
        text: string,
        icon: React.ReactNode,
        props: React.ButtonHTMLAttributes<HTMLButtonElement>,
    ) => (
        <button type="button" className={SEGMENT} {...props}>
            {icon}
            {text}
        </button>
    );

    const Root = inlineEdit ? SidebarMenuItem : "div";

    return (
        <>
            <Root
                className={cn("relative", inlineEdit ? "p-2" : "px-2 pb-1")}
                style={
                    banded && style
                        ? { backgroundColor: style.fill, color: style.ink }
                        : undefined
                }
            >
                {banded && style && (
                    <PatternFill pattern={style.pattern} ink={style.ink} />
                )}
                {banded && (
                    <div className="relative flex flex-wrap items-baseline justify-between gap-x-2 py-1">
                        <span className="text-[15px] font-semibold">
                            {label}
                            {colorblind && style && ` (${style.name} pin)`}
                        </span>
                        <span className="text-xs tabular-nums">
                            {formatCoordinates(latitude, longitude)}
                        </span>
                    </div>
                )}

                {inlineEdit && (
                    <div className="mb-2 flex w-full flex-col gap-2">
                        <LatLngEditForm
                            latitude={latitude}
                            longitude={longitude}
                            onChange={change}
                            disabled={disabled}
                        />
                    </div>
                )}
                <div
                    role="group"
                    aria-label={label}
                    className={cn(
                        "relative grid divide-x divide-border overflow-hidden rounded-md bg-card text-foreground",
                        inlineEdit ? "grid-cols-3" : "grid-cols-4",
                    )}
                >
                    {!inlineEdit && (
                        <Dialog>
                            <DialogTrigger
                                disabled={disabled}
                                className={cn(
                                    BUTTON,
                                    "min-h-10 flex-col gap-0 py-0.5 text-xs",
                                )}
                            >
                                <EditIcon aria-hidden className="size-4" />
                                Edit
                            </DialogTrigger>
                            <DialogContent>
                                <DialogHeader>
                                    <DialogTitle className="text-[17px]">
                                        Update {label}
                                    </DialogTitle>
                                </DialogHeader>
                                <LatLngEditForm
                                    latitude={latitude}
                                    longitude={longitude}
                                    onChange={change}
                                    disabled={disabled}
                                />
                                <DialogFooter>
                                    <DialogClose asChild>
                                        <Button>Done</Button>
                                    </DialogClose>
                                </DialogFooter>
                            </DialogContent>
                        </Dialog>
                    )}
                    {action(
                        "GPS",
                        locating ? (
                            spinner
                        ) : (
                            <LocateIcon aria-hidden className="size-4" />
                        ),
                        { onClick: locate, disabled },
                    )}
                    {action(
                        "Copy",
                        <ClipboardCopyIcon aria-hidden className="size-4" />,
                        {
                            onClick: copy,
                        },
                    )}
                    {action(
                        "Paste",
                        pasting ? (
                            spinner
                        ) : (
                            <ClipboardPasteIcon
                                aria-hidden
                                className="size-4"
                            />
                        ),
                        { onClick: paste, disabled },
                    )}
                </div>
                {pasteText !== null && (
                    <div className="relative flex flex-col gap-2 pt-2">
                        <textarea
                            autoFocus
                            rows={2}
                            className="w-full rounded-md border border-input bg-card p-2 text-base text-foreground"
                            aria-label="Coordinates, map link or plus code"
                            placeholder="Paste coordinates or a map link here"
                            value={pasteText}
                            onChange={(e) => setPasteText(e.target.value)}
                        />
                        <div className="grid grid-cols-2 gap-1">
                            <button
                                type="button"
                                className={BUTTON}
                                onClick={() => setPasteText(null)}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className={cn(BUTTON, BUTTON_SELECTED)}
                                onClick={() => applyText(pasteText)}
                            >
                                Use coordinates
                            </button>
                        </div>
                    </div>
                )}
            </Root>
            {children}
        </>
    );
};
