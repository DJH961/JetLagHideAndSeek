import { useStore } from "@nanostores/react";
import { Check, ChevronsUpDown, Minus, Pencil, Undo2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "react-toastify";

import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import { useTutorialStep } from "@/hooks/use-tutorial-step";
import { useDebounce } from "@/hooks/useDebounce";
import {
    additionalMapGeoLocations,
    defaultUnit,
    mapGeoJSON,
    mapGeoLocation,
    polyGeoJSON,
    questions,
} from "@/lib/context";
import { isLocked } from "@/lib/game/ledger";
import { clearQuestions } from "@/lib/game/requests";
import { drawArea } from "@/lib/mapOverlays";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import {
    CacheType,
    clearCache,
    determineName,
    geocode,
    type OpenStreetMap,
    placeDetail,
    placeKind,
} from "@/maps/api";

import { Button } from "./ui/button";

export const PlacePicker = ({
    className = "",
}: {
    value?: OpenStreetMap | null;
    debounce?: number;
    placeholder?: string;
    language?: string;
    className?: string;
}) => {
    const $mapGeoLocation = useStore(mapGeoLocation);
    const $additionalMapGeoLocations = useStore(additionalMapGeoLocations);
    const $polyGeoJSON = useStore(polyGeoJSON);
    const [open, setOpen] = useState(false);
    const [inputValue, setInputValue] = useState("");
    const debouncedValue = useDebounce<string>(inputValue);
    const [results, setResults] = useState<OpenStreetMap[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);

    useEffect(() => {
        let outdated = false;
        setError(false);
        setResults([]);
        setLoading(debouncedValue !== "");
        if (debouncedValue !== "") {
            geocode(debouncedValue, "en")
                .then((x) => {
                    if (outdated) return;
                    setResults(x);
                    setLoading(false);
                })
                .catch((e) => {
                    if (outdated) return;
                    console.log(e);
                    setError(true);
                    setLoading(false);
                });
        }
        return () => {
            outdated = true;
        };
    }, [debouncedValue]);

    const inRoom = !!useStore(room);
    const unit = useStore(defaultUnit) === "miles" ? "miles" : "kilometers";
    const fullLabel = (r: OpenStreetMap) =>
        `${r.properties.name}, ${placeKind(r)}, ${placeDetail(r, unit)}`;
    const _placeLabels = results.map(fullLabel);
    const _placeLabelCounts: Record<string, number> = {};
    _placeLabels.forEach((l) => {
        _placeLabelCounts[l] = (_placeLabelCounts[l] || 0) + 1;
    });
    const _placeSeen: Record<string, number> = {};

    const placeName = $polyGeoJSON
        ? "Drawn area"
        : $mapGeoLocation?.properties?.name
          ? [
                $mapGeoLocation,
                ...$additionalMapGeoLocations.map((x) => x.location),
            ]
                .map(
                    (location) =>
                        `${location.properties.name} (${placeKind(location).toLowerCase()})`,
                )
                .join("; ")
          : "Game area";

    const locked = () => {
        const is = isLocked.get();
        if (is) toast.error("The area is locked during a game");
        return is;
    };

    const areaChanged = () => {
        mapGeoJSON.set(null);
        polyGeoJSON.set(null);
        questions.set([...questions.get()]);
    };

    return (
        <Popover open={useTutorialStep(open, [1])} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    className={cn(
                        "h-11 justify-between bg-card px-3 shadow-md",
                        className,
                    )}
                    data-tutorial-id="place-picker"
                >
                    <span className="truncate">{placeName}</span>
                    <ChevronsUpDown className="opacity-60" aria-hidden />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                className="max-h-[var(--radix-popover-content-available-height)] w-[min(340px,calc(100vw-1rem))] overflow-y-auto p-0"
                data-tutorial-id="place-picker-content"
            >
                <div className="flex gap-1 border-b p-1 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:whitespace-normal">
                    {$polyGeoJSON && (
                        <Button
                            variant="outline"
                            className="h-11 font-normal"
                            onClick={() => {
                                if (locked()) return;
                                polyGeoJSON.set(null);
                                mapGeoJSON.set(null);
                                questions.set([...questions.get()]);
                            }}
                        >
                            <Undo2 aria-hidden />
                            Back to selected places
                        </Button>
                    )}
                    <Button
                        variant="outline"
                        className="h-11 font-normal"
                        onClick={() => {
                            if (locked()) return;
                            drawArea.set(true);
                            setOpen(false);
                        }}
                    >
                        <Pencil aria-hidden />
                        Draw game area
                    </Button>
                </div>
                <ul
                    className={cn(
                        "flex flex-col",
                        $polyGeoJSON && "bg-muted text-muted-foreground",
                    )}
                >
                    {[
                        { location: $mapGeoLocation, added: true, base: true },
                        ...$additionalMapGeoLocations,
                    ].map((location) => (
                        <li
                            className="flex min-h-11 items-center gap-1 border-b pl-3 pr-1 text-sm"
                            key={determineName(location.location)}
                        >
                            <span
                                className={cn(
                                    "min-w-0 flex-1 truncate",
                                    !location.added && "line-through",
                                )}
                            >
                                {location.location.properties.name}
                                <span className="text-muted-foreground">
                                    {" · "}
                                    {placeKind(location.location)}
                                </span>
                            </span>
                            {!$polyGeoJSON && !location.base && (
                                <button
                                    type="button"
                                    aria-pressed={location.added}
                                    onClick={() => {
                                        if (locked()) return;
                                        location.added = !location.added;
                                        additionalMapGeoLocations.set([
                                            ...$additionalMapGeoLocations,
                                        ]);
                                        areaChanged();
                                    }}
                                    className="flex h-10 shrink-0 items-center gap-1 rounded-md px-2 text-[13px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    {location.added ? (
                                        <Check className="size-4" aria-hidden />
                                    ) : (
                                        <Minus className="size-4" aria-hidden />
                                    )}
                                    {location.added ? "Included" : "Excluded"}
                                </button>
                            )}
                            {!$polyGeoJSON && (
                                <button
                                    type="button"
                                    aria-label={`Remove ${location.location.properties.name}, ${placeKind(location.location)}`}
                                    className="flex size-10 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() => {
                                        if (locked()) return;
                                        if (location.base) {
                                            const addedLocations =
                                                $additionalMapGeoLocations.filter(
                                                    (x) => x.added === true,
                                                );

                                            if (addedLocations.length > 0) {
                                                addedLocations[0].base = true;
                                                additionalMapGeoLocations.set(
                                                    additionalMapGeoLocations
                                                        .get()
                                                        .filter(
                                                            (x) =>
                                                                x.base !== true,
                                                        ),
                                                );
                                                mapGeoLocation.set(
                                                    addedLocations[0].location,
                                                );
                                            } else {
                                                return toast.error(
                                                    "Add another place before removing this one.",
                                                );
                                            }
                                        } else {
                                            additionalMapGeoLocations.set(
                                                $additionalMapGeoLocations.filter(
                                                    (x) =>
                                                        x.location.properties
                                                            .osm_id !==
                                                        location.location
                                                            .properties.osm_id,
                                                ),
                                            );
                                        }

                                        areaChanged();
                                    }}
                                >
                                    <X className="size-4" aria-hidden />
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
                <Command shouldFilter={false}>
                    <CommandInput
                        placeholder="Search a place to add"
                        onValueChange={setInputValue}
                    />
                    <CommandList>
                        <CommandEmpty
                            className={inputValue ? undefined : "hidden"}
                        >
                            {loading ? (
                                <>Searching…</>
                            ) : error ? (
                                <>
                                    Place search is down. Draw the area with the
                                    polygon tool on the map instead.
                                </>
                            ) : (
                                "No places found."
                            )}
                        </CommandEmpty>
                        <CommandGroup>
                            {results.map((result) => (
                                <CommandItem
                                    key={`${result.properties.osm_id}${result.properties.name}`}
                                    onSelect={() => {
                                        if (locked()) return;
                                        additionalMapGeoLocations.set([
                                            ...additionalMapGeoLocations.get(),
                                            {
                                                added: true,
                                                location: result,
                                                base: false,
                                            },
                                        ]);

                                        mapGeoJSON.set(null);
                                        polyGeoJSON.set(null);
                                        questions.set([...questions.get()]);
                                    }}
                                    className="min-h-10 cursor-pointer"
                                >
                                    {(() => {
                                        const _label = fullLabel(result);
                                        const _num = (_placeSeen[_label] =
                                            (_placeSeen[_label] || 0) + 1);
                                        const detail = placeDetail(
                                            result,
                                            unit,
                                        );
                                        return (
                                            <span className="flex min-w-0 flex-col">
                                                <span>
                                                    <span className="font-semibold">
                                                        {result.properties.name}
                                                    </span>
                                                    {" · "}
                                                    {placeKind(result)}
                                                    {_placeLabelCounts[_label] >
                                                        1 && ` (${_num})`}
                                                </span>
                                                {detail && (
                                                    <span className="text-[13px] opacity-70">
                                                        {detail}
                                                    </span>
                                                )}
                                            </span>
                                        );
                                    })()}
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </CommandList>
                    <Button
                        variant="outline"
                        className="m-1 font-normal text-destructive"
                        onClick={() => {
                            if (locked()) return;
                            mapGeoJSON.set(null);
                            polyGeoJSON.set(null);
                            clearQuestions();
                            clearCache(CacheType.ZONE_CACHE);
                        }}
                    >
                        {inRoom
                            ? "Clear drafts and cache"
                            : "Clear questions and cache"}
                    </Button>
                </Command>
            </PopoverContent>
        </Popover>
    );
};
