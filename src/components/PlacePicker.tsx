import { useStore } from "@nanostores/react";
import {
    Check,
    ChevronsUpDown,
    Minus,
    Pencil,
    TriangleAlert,
    Undo2,
    X,
} from "lucide-react";
import { useEffect, useState } from "react";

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
import { changeArea } from "@/lib/areaChange";
import {
    areaLabel,
    findReady,
    readyArea,
    readyDetail,
    readyPackOf,
} from "@/lib/areas";
import {
    additionalMapGeoLocations,
    defaultUnit,
    mapGeoJSON,
    mapGeoLocation,
    polyGeoJSON,
    questions,
} from "@/lib/context";
import { lostWithArea } from "@/lib/game/clearing";
import { isLocked } from "@/lib/game/ledger";
import { dropProposal, proposals, propose } from "@/lib/game/proposals";
import { clearQuestions } from "@/lib/game/requests";
import { stopForRest } from "@/lib/game/resting";
import { areaText } from "@/lib/game/setupChange";
import { drawArea } from "@/lib/mapOverlays";
import { isUntouchedArea } from "@/lib/prepareArea";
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

import { AskBar } from "./game/AskBar";
import { PrepareRow } from "./PrepareRow";
import { Rows } from "./tabs/parts";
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
    /** What is being put together; it counts once the picker is closed. */
    const [edited, setEdited] = useState<GameArea | null>(null);
    /** They tried to go on with no place at all. */
    const [missing, setMissing] = useState(false);
    /** A new area which costs questions, until that is confirmed. */
    const [asking, setAsking] = useState<
        { area: GameArea } | { draw: true } | null
    >(null);
    const lostByMove = useStore(lostWithArea);
    /** As it would be, with what was not asked for yet. */
    const shown: GameArea = edited ||
        (gameLocked && draft?.area) || {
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

    /** The next place replaces what is there, instead of adding to it. */
    const fresh = !!shown.polygon || (!edited && isUntouchedArea());
    const ready = findReady(debouncedValue).filter(
        (x) => x !== readyPackOf(shown.polygon),
    );

    const change = (more: Partial<GameArea>) => {
        setEdited({ ...shown, ...more });
        setMissing(false);
        setInputValue("");
    };

    const apply = (next: GameArea) => void changeArea(next);

    /**
     * Once before a game; during one, the other side is asked. False when there
     * is no place to play in, so the picker has to stay.
     */
    const finish = (next: GameArea | null): boolean => {
        if (!next) return true;
        if (!next.location && !next.polygon) {
            setMissing(true);
            return false;
        }
        const now: GameArea = {
            location: mapGeoLocation.get(),
            additionalLocations: additionalMapGeoLocations.get(),
            polygon: polyGeoJSON.get(),
        };
        setEdited(null);
        setMissing(false);
        if (isLocked.get()) {
            if (sameJson(now, next)) {
                dropProposal("area");
                return true;
            }
            const stations = stationsForArea(now.polygon, next.polygon);
            propose("area", areaText(now, next), {
                area: { area: next, ...(stations && { stations }) },
            });
            // Open for the button which asks the other side
            return false;
        }
        if (sameJson(now, next)) return true;
        if (lostWithArea.get()) setAsking({ area: next });
        else apply(next);
        return true;
    };

    const clear = () => {
        // Asked before it could change the area of a game
        if (isLocked.get()) return;
        // Only a drawing goes: a ready-made area loads anew like any other
        if (!readyPackOf(polyGeoJSON.get())) {
            const stations = stationsForArea(polyGeoJSON.get(), null);
            polyGeoJSON.set(null);
            if (stations) applyStations(stations);
        }
        mapGeoJSON.set(null);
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
        ...($polyGeoJSON && !readyPackOf($polyGeoJSON)
            ? ["the drawn area"]
            : []),
        "the saved map of the game area",
    ];

    const picker = (
        <Popover
            open={useTutorialStep(open, [1])}
            onOpenChange={(next) => {
                setInputValue("");
                if (next) setOpen(!stopForRest());
                else if (finish(edited)) setOpen(false);
            }}
        >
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
                <div className="flex flex-wrap gap-1 border-b p-1 [&>button]:min-w-0 [&>button]:grow [&>button]:basis-24 [&>button]:whitespace-normal">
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
                            Back to {mapGeoLocation.get().properties.name}
                        </Button>
                    )}
                    <Button
                        variant="outline"
                        className="h-11 font-normal"
                        onClick={() => {
                            setEdited(null);
                            setMissing(false);
                            setOpen(false);
                            if (lostByMove && !gameLocked) {
                                setAsking({ draw: true });
                            } else drawArea.set(true);
                        }}
                    >
                        <Pencil aria-hidden />
                        Draw game area
                    </Button>
                </div>
                {shown.polygon && (
                    <p className="flex min-h-11 items-center border-b px-3 text-sm">
                        {areaLabel(shown.polygon)}
                    </p>
                )}
                <ul className="flex flex-col empty:hidden">
                    {[
                        ...(shown.location && !shown.polygon
                            ? [
                                  {
                                      location: shown.location,
                                      added: true,
                                      base: true,
                                  },
                              ]
                            : []),
                        ...(shown.polygon ? [] : places),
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
                            {!location.base && (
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
                            <button
                                type="button"
                                aria-label={`Remove ${location.location.properties.name}, ${placeKind(location.location)}`}
                                className="flex size-10 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() => {
                                    if (location.base) {
                                        // The next one takes its place
                                        const next = places.find(
                                            (x) => x.added,
                                        );
                                        change({
                                            location: next?.location ?? null,
                                            additionalLocations: places.filter(
                                                (x) => x !== next,
                                            ),
                                            polygon: null,
                                        });
                                    } else {
                                        change({
                                            additionalLocations: places.filter(
                                                (x) =>
                                                    x.location.properties
                                                        .osm_id !==
                                                    location.location.properties
                                                        .osm_id,
                                            ),
                                            polygon: null,
                                        });
                                    }
                                }}
                            >
                                <X className="size-4" aria-hidden />
                            </button>
                        </li>
                    ))}
                </ul>
                {!shown.location && !shown.polygon && (
                    <p
                        className={cn(
                            "flex items-center gap-2 px-3 py-2 text-[13px]",
                            missing &&
                                "bg-destructive text-[15px] font-semibold text-destructive-foreground",
                        )}
                        role="status"
                    >
                        {missing && (
                            <TriangleAlert
                                aria-hidden
                                className="size-4 shrink-0"
                            />
                        )}
                        {missing
                            ? "Choose a place first. Search for one below."
                            : "No place chosen yet. Search for one below."}
                    </p>
                )}
                <Command shouldFilter={false}>
                    <CommandInput
                        placeholder={
                            fresh ? "Search a place" : "Search a place to add"
                        }
                        value={inputValue}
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
                            {ready.map((pack) => (
                                <CommandItem
                                    key={pack.id}
                                    value={pack.id}
                                    onSelect={() =>
                                        change({
                                            // Stays for the way back
                                            location:
                                                shown.location ??
                                                mapGeoLocation.get(),
                                            polygon: readyArea(pack),
                                        })
                                    }
                                    className="min-h-10 cursor-pointer"
                                >
                                    <span className="flex min-w-0 flex-col">
                                        <span>
                                            <span className="font-semibold">
                                                {pack.name}
                                            </span>
                                            {" · Region"}
                                        </span>
                                        <span className="text-[13px] opacity-70">
                                            {readyDetail(pack, unit)}
                                        </span>
                                    </span>
                                </CommandItem>
                            ))}
                            {results.map((result) => (
                                <CommandItem
                                    key={`${result.properties.osm_id}${result.properties.name}`}
                                    onSelect={() =>
                                        change(
                                            shown.location && !fresh
                                                ? {
                                                      additionalLocations: [
                                                          ...places,
                                                          {
                                                              added: true,
                                                              location: result,
                                                              base: false,
                                                          },
                                                      ],
                                                      polygon: null,
                                                  }
                                                : {
                                                      location: result,
                                                      additionalLocations: [],
                                                      polygon: null,
                                                  },
                                        )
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
                {edited && (
                    <div className="sticky bottom-0 flex gap-2 border-t bg-popover p-2 [&>button]:h-11 [&>button]:flex-1">
                        <Button
                            variant="outline"
                            onClick={() => {
                                setEdited(null);
                                setMissing(false);
                                setOpen(false);
                            }}
                        >
                            Keep the old area
                        </Button>
                        <Button
                            onClick={() => finish(edited) && setOpen(false)}
                        >
                            Use this area
                        </Button>
                    </div>
                )}
                {!edited && !isUntouchedArea() && (
                    <Rows>
                        <PrepareRow />
                    </Rows>
                )}
                {!edited && <AskBar className="sticky bottom-0 m-1" />}
            </PopoverContent>
        </Popover>
    );

    return (
        <>
            {picker}
            <AlertDialog
                open={!!asking}
                onOpenChange={(next) => !next && setAsking(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            Change the game area?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            This clears {lostByMove ?? "nothing"}
                            {inRoom && ", for everybody in the room"}: a new
                            area starts a new round. Saved results stay.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="h-11">
                            Keep the old area
                        </AlertDialogCancel>
                        <AlertDialogAction
                            className="h-11"
                            onClick={() => {
                                // A game may have begun meanwhile
                                if (!asking || isLocked.get()) return;
                                if ("draw" in asking) drawArea.set(true);
                                else apply(asking.area);
                            }}
                        >
                            {asking && "draw" in asking
                                ? "Draw a new one"
                                : "Change and clear"}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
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
