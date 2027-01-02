import { useStore } from "@nanostores/react";
import { OpenLocationCode } from "open-location-code";
import { useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import {
    ClipboardCopyIcon,
    ClipboardPasteIcon,
    EditIcon,
    LocateIcon,
    MapPin,
} from "@/components/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDebounce } from "@/hooks/useDebounce";
import { allowGooglePlusCodes } from "@/lib/context";
import { gps, noGps } from "@/lib/gps";
import { parseCoordinates } from "@/lib/parseCoordinates";
import { deferCommit, flushDeferred } from "@/lib/pinMove";
import { splitPlusCode } from "@/lib/plusCode";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import {
    determineName,
    geocode,
    type OpenStreetMap,
    placeKind,
} from "@/maps/api";

import { NumberInput } from "./cards/NumberInput";
import { PinText } from "./cards/PinText";
import { BUTTON, BUTTON_SELECTED } from "./cards/shared";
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

    // Typed numbers wait like a dropped pin, rather than count at every key
    const typed = useRef<{ lat?: number; lng?: number }>({});
    const latest = useRef(onChange);
    latest.current = onChange;
    const type = (part: { lat?: number; lng?: number }) => {
        Object.assign(typed.current, part);
        deferCommit(typed, () => {
            const { lat, lng } = typed.current;
            typed.current = {};
            latest.current(lat ?? null, lng ?? null);
        });
    };
    useEffect(() => () => flushDeferred(typed), []);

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

    const label = (r: OpenStreetMap) => `${determineName(r)} · ${placeKind(r)}`;
    const _latlngLabels = results.map(label);
    const _latlngLabelCounts: Record<string, number> = {};
    _latlngLabels.forEach((l) => {
        _latlngLabelCounts[l] = (_latlngLabelCounts[l] || 0) + 1;
    });
    const _latlngLabelByKey: Record<string, string> = {};
    const _latlngOcc: Record<string, number> = {};
    results.forEach((r) => {
        const key = `${r.properties.osm_id}${r.properties.name}`;
        const lbl = label(r);
        const idx = (_latlngOcc[lbl] = (_latlngOcc[lbl] || 0) + 1);
        _latlngLabelByKey[key] =
            _latlngLabelCounts[lbl] > 1 ? `${lbl} (${idx})` : lbl;
    });

    return (
        <>
            <Command shouldFilter={false}>
                <CommandInput
                    placeholder="Search place..."
                    onValueChange={setInputValue}
                    disabled={disabled}
                />
                <CommandList>
                    <CommandEmpty className={inputValue ? undefined : "hidden"}>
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
                                        _latlngLabelByKey[_key] || label(result)
                                    );
                                })()}
                            </CommandItem>
                        ))}
                    </CommandGroup>
                </CommandList>
            </Command>
            <div
                className="flex gap-2 items-center"
                onBlur={() => flushDeferred(typed)}
            >
                <Label className="min-w-16">Latitude</Label>
                <NumberInput
                    value={Math.abs(latitude)}
                    min={0}
                    max={90}
                    onChange={(value) =>
                        type({
                            lat:
                                value *
                                (latitude !== 0 ? Math.sign(latitude) : -1),
                        })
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
            <div
                className="flex gap-2 items-center"
                onBlur={() => flushDeferred(typed)}
            >
                <Label className="min-w-16">Longitude</Label>
                <NumberInput
                    value={Math.abs(longitude)}
                    min={0}
                    max={180}
                    onChange={(value) =>
                        type({
                            lng:
                                value *
                                (longitude !== 0 ? Math.sign(longitude) : -1),
                        })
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

                                const { code: start, place } =
                                    splitPlusCode(code);
                                let codeBase = start;

                                if (!olc.isValid(codeBase)) {
                                    toast.error("Invalid Google Plus code");
                                    return;
                                }

                                if (olc.isShort(codeBase)) {
                                    if (!place) {
                                        toast.error(
                                            "Add the town after the code",
                                        );
                                        return;
                                    }

                                    setLoading(true);

                                    const geo = await geocode(
                                        place,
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
    "flex min-h-10 min-w-0 flex-wrap items-center justify-center gap-x-1 px-1 text-[13px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export const formatCoordinates = (latitude: number, longitude: number) =>
    `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;

export const LatitudeLongitude = ({
    latitude,
    longitude,
    onChange,
    label = "Location",
    children,
    disabled,
    inlineEdit = false,
    banded = false,
}: {
    latitude: number;
    longitude: number;
    onChange: (lat: number | null, lng: number | null) => void;
    label?: string;
    className?: string;
    children?: React.ReactNode;
    disabled?: boolean;
    inlineEdit?: boolean;
    /** With its name in the band of the card, for questions with two pins. */
    banded?: boolean;
}) => {
    /** In a room copying and pasting is rare, so it moves behind "Edit". */
    const compact = !!useStore(room) && !inlineEdit;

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
        const geolocation = gps();
        if (!geolocation) {
            toast.error("Geolocation is not supported by this browser.");
            return;
        }
        const id = ++request.current;
        setPasting(false);
        setLocating(true);
        geolocation.getCurrentPosition(
            (position) => {
                if (id !== request.current) return;
                setLocating(false);
                onChange(position.coords.latitude, position.coords.longitude);
            },
            (error) => {
                if (id !== request.current) return;
                setLocating(false);
                toast.error(
                    noGps.get()
                        ? error.message
                        : (GPS_ERRORS[error.code] ??
                              "Could not fetch location."),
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

    const pasteBox = pasteText !== null && (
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
    );

    const copyPaste = (
        <>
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
                    <ClipboardPasteIcon aria-hidden className="size-4" />
                ),
                { onClick: paste, disabled },
            )}
        </>
    );

    const Root = inlineEdit ? SidebarMenuItem : "div";

    return (
        <>
            <Root
                className={cn(
                    "relative",
                    inlineEdit
                        ? "p-2"
                        : compact
                          ? "flex items-center justify-between gap-2 px-2 py-0.5"
                          : "px-2 pb-1",
                )}
            >
                {banded && compact && (
                    <p className="relative min-w-0 flex-1 text-[13px] font-semibold leading-tight">
                        {label}
                        <span className="block text-xs font-normal">
                            <PinText at={{ lat: latitude, lng: longitude }} />
                        </span>
                    </p>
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
                {/* Alone: where the pin is, in one box with what changes it */}
                {!inlineEdit && !compact && (
                    <p className="relative flex flex-wrap items-center justify-center gap-x-2 rounded-t-md border-b border-border bg-card px-2 py-1 text-xs tabular-nums text-foreground">
                        {banded && (
                            <span className="mr-auto font-semibold">
                                {label}
                            </span>
                        )}
                        <span className="whitespace-nowrap">
                            <MapPin
                                aria-hidden
                                className="mr-1 inline size-3 align-[-2px]"
                            />
                            <span className="sr-only">Pin at </span>
                            {formatCoordinates(latitude, longitude)}
                        </span>
                    </p>
                )}
                <div
                    role="group"
                    aria-label={label}
                    className={cn(
                        "relative grid divide-x divide-border overflow-hidden bg-card text-foreground",
                        inlineEdit || compact ? "rounded-md" : "rounded-b-md",
                        inlineEdit
                            ? "grid-cols-3"
                            : compact
                              ? "shrink-0 grid-cols-2"
                              : "grid-cols-4",
                    )}
                >
                    {!inlineEdit && (
                        <Dialog>
                            <DialogTrigger
                                disabled={disabled}
                                className={SEGMENT}
                            >
                                <EditIcon aria-hidden className="size-4" />
                                Edit
                            </DialogTrigger>
                            <DialogContent>
                                <DialogHeader>
                                    <DialogTitle className="text-[15px]">
                                        Update {label}
                                    </DialogTitle>
                                </DialogHeader>
                                <LatLngEditForm
                                    latitude={latitude}
                                    longitude={longitude}
                                    onChange={change}
                                    disabled={disabled}
                                />
                                {compact && (
                                    <div>
                                        <div className="grid grid-cols-2 divide-x divide-border overflow-hidden rounded-md border border-border">
                                            {copyPaste}
                                        </div>
                                        {pasteBox}
                                    </div>
                                )}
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
                    {!compact && copyPaste}
                </div>
                {!compact && pasteBox}
            </Root>
            {children}
        </>
    );
};
