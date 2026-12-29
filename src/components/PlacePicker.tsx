import { useStore } from "@nanostores/react";
import {
    Check,
    ChevronsUpDown,
    Minus,
    Pencil,
    Undo2,
    Waves,
    X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "react-toastify";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { dropProposal, proposals, propose } from "@/lib/game/proposals";
import { clearQuestions } from "@/lib/game/requests";
import { stopForRest } from "@/lib/game/resting";
import { areaText } from "@/lib/game/setupChange";
import { drawArea } from "@/lib/mapOverlays";
import { stationsForArea } from "@/lib/readyArea";
import { applyStations, type GameArea, sameJson } from "@/lib/share/mapState";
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
import {
    areaLabel,
    isLakeConstance,
    LAKE_CONSTANCE,
    lakeConstanceArea,
} from "@/maps/lakeConstance";

import { AskBar } from "./game/AskBar";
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
    const gameLocked = useStore(isLocked);
    const draft = useStore(proposals).area?.change.area as
        | { area: GameArea }
        | undefined;
    /** As it would be, with what was not asked for yet. */
    const shown: GameArea = (gameLocked && draft?.area) || {
        location: $mapGeoLocation,
        additionalLocations: $additionalMapGeoLocations,
        polygon: $polyGeoJSON,
    };
    const places = shown.additionalLocations;
    const [open, setOpen] = useState(false);
    const [clearing, setClearing] = useState(false);
    const count = useStore(questions).length;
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
        ? areaLabel($polyGeoJSON)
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

    /** At once before a game; during one, the other side is asked. */
    const change = (more: Partial<GameArea>) => {
        const next = { ...shown, ...more };
        if (isLocked.get()) {
            const now: GameArea = {
                location: mapGeoLocation.get(),
                additionalLocations: additionalMapGeoLocations.get(),
                polygon: polyGeoJSON.get(),
            };
            if (sameJson(now, next)) return dropProposal("area");
            const stations = stationsForArea(now.polygon, next.polygon);
            propose("area", areaText(now, next), {
                area: { area: next, ...(stations && { stations }) },
            });
            return;
        }
        const stations = stationsForArea(polyGeoJSON.get(), next.polygon);
        mapGeoLocation.set(next.location!);
        additionalMapGeoLocations.set(next.additionalLocations);
        polyGeoJSON.set(next.polygon as any);
        if (stations) applyStations(stations);
        mapGeoJSON.set(null);
        questions.set([...questions.get()]);
    };

    const clear = () => {
        // Asked before it could change the area of a game
        if (isLocked.get()) return;
        const stations = stationsForArea(polyGeoJSON.get(), null);
        mapGeoJSON.set(null);
        polyGeoJSON.set(null);
        if (stations) applyStations(stations);
        clearQuestions();
        clearCache(CacheType.ZONE_CACHE);
    };
    const lost = [
        ...(count
            ? [
                  inRoom
                      ? "your drafts"
                      : `${count} question${count === 1 ? "" : "s"}`,
              ]
            : []),
        ...($polyGeoJSON && !isLakeConstance($polyGeoJSON)
            ? ["the drawn area"]
            : []),
        "the saved map of the game area",
    ];

    const picker = (
        <Popover open={useTutorialStep(open, [1])} onOpenChange={(next) => setOpen(next && !stopForRest())}>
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
                    {shown.polygon && (
                        <Button
                            variant="outline"
                            className="h-11 font-normal"
                            onClick={() =>
                                change({
                                    location: mapGeoLocation.get(),
                                    additionalLocations:
                                        additionalMapGeoLocations.get(),
                                    polygon: null,
                                })
                            }
                        >
                            <Undo2 aria-hidden />
                            Back to selected places
                        </Button>
                    )}
                    <Button
                        variant="outline"
                        className="h-11 font-normal"
                        onClick={() => {
                            drawArea.set(true);
                            setOpen(false);
                        }}
                    >
                        <Pencil aria-hidden />
                        Draw game area
                    </Button>
                    {!isLakeConstance(shown.polygon) && (
                        <Button
                            variant="outline"
                            className="h-11 font-normal"
                            onClick={() => {
                                change({ polygon: lakeConstanceArea() });
                                setOpen(false);
                            }}
                        >
                            <Waves aria-hidden />
                            {LAKE_CONSTANCE}
                        </Button>
                    )}
                </div>
                <ul
                    className={cn(
                        "flex flex-col",
                        shown.polygon && "bg-muted text-muted-foreground",
                    )}
                >
                    {[
                        { location: shown.location!, added: true, base: true },
                        ...places,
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
                            {!shown.polygon && !location.base && (
                                <button
                                    type="button"
                                    aria-pressed={location.added}
                                    onClick={() =>
                                        change({
                                            additionalLocations: places.map(
                                                (x) =>
                                                    x === location
                                                        ? {
                                                              ...x,
                                                              added: !x.added,
                                                          }
                                                        : x,
                                            ),
                                            polygon: null,
                                        })
                                    }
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
                            {!shown.polygon && (
                                <button
                                    type="button"
                                    aria-label={`Remove ${location.location.properties.name}, ${placeKind(location.location)}`}
                                    className="flex size-10 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() => {
                                        if (location.base) {
                                            const next = places.find(
                                                (x) => x.added,
                                            );
                                            if (!next) {
                                                return toast.error(
                                                    "Add another place before removing this one.",
                                                );
                                            }
                                            change({
                                                location: next.location,
                                                additionalLocations:
                                                    places.filter(
                                                        (x) => x !== next,
                                                    ),
                                                polygon: null,
                                            });
                                        } else {
                                            change({
                                                additionalLocations:
                                                    places.filter(
                                                        (x) =>
                                                            x.location
                                                                .properties
                                                                .osm_id !==
                                                            location.location
                                                                .properties
                                                                .osm_id,
                                                    ),
                                                polygon: null,
                                            });
                                        }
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
                                    onSelect={() =>
                                        change({
                                            additionalLocations: [
                                                ...places,
                                                {
                                                    added: true,
                                                    location: result,
                                                    base: false,
                                                },
                                            ],
                                            polygon: null,
                                        })
                                    }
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
                        // It would bring back the places under a drawn area
                        disabled={gameLocked}
                        onClick={() => {
                            setOpen(false);
                            setClearing(true);
                        }}
                    >
                        {inRoom
                            ? "Clear drafts and cache"
                            : "Clear questions and cache"}
                    </Button>
                    {gameLocked && (
                        <p className="px-2 pb-1 text-[13px] text-muted-foreground">
                            Not during a game: it could change the area.
                        </p>
                    )}
                </Command>
                <AskBar className="sticky bottom-0 m-1" />
            </PopoverContent>
        </Popover>
    );

    return (
        <>
            {picker}
            <AlertDialog open={clearing} onOpenChange={setClearing}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {inRoom
                                ? "Clear drafts and cache?"
                                : "Clear questions and cache?"}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            You lose{" "}
                            {lost.length > 1
                                ? `${lost.slice(0, -1).join(", ")} and ${lost[lost.length - 1]}`
                                : lost[0]}
                            . The area has to load again, which can take minutes
                            when the map servers are slow.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="h-11">
                            Keep
                        </AlertDialogCancel>
                        <AlertDialogAction className="h-11" onClick={clear}>
                            Clear
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
};
