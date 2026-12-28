/** Mediocre Travel Agent: the place, and what it says about the hiders. */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import {
    ClipboardPaste,
    LocateFixed,
    MapPin,
    Plane,
    Search,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { noticeToast } from "@/components/game/NoticeToast";
import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { currentPosition, pickOnMap } from "@/components/hider/useStationList";
import { Note, Sheet } from "@/components/share/parts";
import { mapGeoJSON, questionFinishedMapData } from "@/lib/context";
import { here, placeOf } from "@/lib/game/cursePlace";
import { asks, records } from "@/lib/game/ledger";
import type { Curse } from "@/lib/game/model";
import {
    clueOf,
    draftTrip,
    editedTrip,
    isFarther,
    ownTrips,
    saveTrip,
    type Trip,
    tripClues,
    tripCurses,
} from "@/lib/game/trips";
import { hider, hidesLocation, runningEndgame } from "@/lib/hider";
import { mapOverlays, type Overlay } from "@/lib/mapOverlays";
import { parseCoordinates } from "@/lib/parseCoordinates";
import { stationSearch, zoneBasisOf } from "@/lib/searchStation";
import { serverNow } from "@/lib/share/endgame";
import { LOCATION_FRESH_MS, players } from "@/lib/share/gameRoom";
import { cn } from "@/lib/utils";
import { determineName, geocode, type OpenStreetMap } from "@/maps/api";
import { type Area, computeQuestionArea, type MapArea } from "@/maps/engine";

const small = cn(actionClass, "flex-auto gap-1.5 px-2 text-[13px]");
const at = ({ lat, lng }: { lat: number; lng: number }) =>
    `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

/** The newest shared location of a seeker, for the hiders. */
const useSeekers = () => {
    const list = useStore(players);
    const now = serverNow();
    return list
        .filter((p) => p.location && now - p.location.at < LOCATION_FRESH_MS)
        .sort((a, b) => b.location!.at - a.location!.at)[0];
};

/** What a trip would take off the map: its part of what is left, 0 to 1. */
const useCut = (trip: Partial<Trip>) => {
    const [cut, setCut] = useState<number | null>(null);
    useEffect(() => {
        setCut(null);
        const clue = clueOf(trip);
        const mapData = mapGeoJSON.get() as MapArea | null;
        const mask = questionFinishedMapData.get();
        if (!clue || !mapData || !mask) return;
        const controller = new AbortController();
        // What the mask covers is ruled out already
        const open = (area: Area) => {
            const left = turf.difference(
                turf.featureCollection([area, ...mask.features]) as any,
            );
            return left ? turf.area(left) : 0;
        };
        void Promise.all([
            computeQuestionArea(clue, mapData, controller.signal),
            computeQuestionArea(
                { ...clue, data: { ...clue.data, warmer: false } } as any,
                mapData,
                controller.signal,
            ),
        ])
            .then(([stays, goes]) => {
                if (controller.signal.aborted) return;
                const out = goes ? open(goes) : 0;
                const all = out + (stays ? open(stays) : 0);
                setCut(all > 0 ? out / all : null);
            })
            .catch(() => {});
        return () => controller.abort();
    }, [JSON.stringify(trip)]);
    return cut;
};

const FindPlace = ({ onFound }: { onFound: (to: Trip["to"]) => void }) => {
    const [text, setText] = useState("");
    const [results, setResults] = useState<OpenStreetMap[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const use = (typed: string) => {
        const found = parseCoordinates(typed);
        if (found) {
            onFound({ lat: found.lat, lng: found.lng });
            setText("");
            setResults(null);
        }
        return !!found;
    };
    const search = async () => {
        setProblem(null);
        if (!text.trim() || use(text)) return;
        setBusy(true);
        try {
            const found = await geocode(encodeURIComponent(text), "en", false);
            setResults(found.slice(0, 6));
        } catch {
            setProblem("Search failed. Tap on the map or paste coordinates.");
        }
        setBusy(false);
    };
    const paste = async () => {
        setProblem(null);
        try {
            if (use(await navigator.clipboard.readText())) return;
            setProblem("No coordinates or map link in the clipboard.");
        } catch {
            setProblem("Could not read the clipboard. Paste into the field.");
        }
    };
    return (
        <>
            <form
                className="flex gap-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    void search();
                }}
            >
                <input
                    type="search"
                    className={cn(inputClass, "min-w-0 flex-1")}
                    aria-label="Name, coordinates or map link of the place"
                    placeholder="Name, coordinates or map link"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                />
                <button
                    type="submit"
                    aria-label="Search"
                    className={actionClass}
                    disabled={busy}
                >
                    <Search aria-hidden className="size-4" />
                </button>
            </form>
            {results && (
                <ul className="flex flex-col divide-y divide-border">
                    {results.length === 0 && (
                        <li className="py-2 text-[13px]">Nothing found.</li>
                    )}
                    {results.map((r) => (
                        <li key={r.properties.osm_id}>
                            <button
                                type="button"
                                className="min-h-11 w-full break-words text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() => {
                                    const [lat, lng] = r.geometry
                                        .coordinates as unknown as number[];
                                    onFound({
                                        lat,
                                        lng,
                                        name: r.properties.name,
                                    });
                                    setResults(null);
                                    setText("");
                                }}
                            >
                                <b>{r.properties.name}</b>{" "}
                                <span className="text-[13px] text-muted-foreground">
                                    {determineName(r)}
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <div className="flex flex-wrap gap-2">
                <button
                    type="button"
                    className={small}
                    onClick={() =>
                        pickOnMap("Tap the place", (lat, lng) =>
                            onFound({ lat, lng }),
                        )
                    }
                >
                    <MapPin aria-hidden className="size-4 shrink-0" />
                    Tap on the map
                </button>
                <button
                    type="button"
                    className={small}
                    onClick={() => void paste()}
                >
                    <ClipboardPaste aria-hidden className="size-4 shrink-0" />
                    Paste
                </button>
            </div>
            {problem && <Note>{problem}</Note>}
        </>
    );
};

/** Both places of a trip; also what comes of it. */
export const TripFields = ({
    value,
    onChange,
    playedAt,
}: {
    value: Partial<Trip>;
    onChange: (value: Partial<Trip>) => void;
    /** When the curse was played; now if it is about to be. */
    playedAt?: number;
}) => {
    const me = useStore(hider);
    const noPlace = useStore(hidesLocation);
    const seeker = useSeekers();
    const list = useStore(asks);
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const latest = useRef(value);
    latest.current = value;
    const { to, from } = value;
    const cut = useCut(value);
    // What counts already takes nothing more off the map
    const counts = useStore(tripClues).some((q) => {
        const { latA, lngA, latB, lngB } = q.data as any;
        return (
            to?.lat === latA &&
            to?.lng === lngA &&
            from?.lat === latB &&
            from?.lng === lngB
        );
    });
    const set = (more: Partial<Trip>) => onChange({ ...value, ...more });

    // The hiders know it from the map, if the seekers share it
    useEffect(() => {
        const shared = seeker?.location;
        if (!me.enabled || from || playedAt !== undefined || !shared) return;
        set({ from: { lat: shared.lat, lng: shared.lng } });
    }, [!!seeker, me.enabled]);

    useEffect(() => {
        draftTrip.set(value);
        return () => draftTrip.set(null);
    }, [JSON.stringify(value)]);

    const lastAsked = list
        .filter((a) => playedAt === undefined || a.at <= playedAt)
        .reverse()
        .map((a) => placeOf(a.key))
        .find(Boolean);
    const useGps = async () => {
        setProblem(null);
        // While the location is shared, it is known already
        const known = here();
        if (known) return set({ from: known });
        setBusy(true);
        try {
            const from = await currentPosition();
            // The place may have been chosen meanwhile
            onChange({ ...latest.current, from });
        } catch (e) {
            setProblem((e as Error).message);
        }
        setBusy(false);
    };
    const spot = !!runningEndgame(me) && !!me.spot;
    const mine = spot ? me.spot : me.station;
    const wrong =
        me.enabled &&
        !noPlace &&
        !!mine &&
        !!to &&
        !!from &&
        !isFarther(mine, { to, from });

    return (
        <>
            <section
                aria-label="The place"
                className="flex flex-col gap-2 rounded-md border border-border p-2"
            >
                <h3 className="text-[15px] font-semibold">
                    {me.enabled
                        ? "Where do you send them?"
                        : "Which place did they name?"}
                </h3>
                {to && (
                    <p role="status" className="break-words text-[15px]">
                        {to.name ?? at(to)}
                    </p>
                )}
                <FindPlace onFound={(found) => set({ to: found })} />
            </section>
            <section
                aria-label="Where the seekers were"
                className="flex flex-col gap-2 rounded-md border border-border p-2"
            >
                <h3 className="text-[15px] font-semibold">
                    {me.enabled
                        ? playedAt === undefined
                            ? "Where are the seekers now?"
                            : "Where were the seekers when it was played?"
                        : "Where were you when it was played?"}
                </h3>
                <p role="status" className="break-words text-[13px]">
                    {from
                        ? at(from)
                        : me.enabled
                          ? "Not known. You can leave it to the seekers."
                          : "Not set yet."}
                </p>
                <div className="flex flex-wrap gap-2">
                    {me.enabled
                        ? seeker && (
                              <button
                                  type="button"
                                  className={small}
                                  onClick={() => {
                                      const { lat, lng } = seeker.location!;
                                      set({ from: { lat, lng } });
                                  }}
                              >
                                  <LocateFixed
                                      aria-hidden
                                      className="size-4 shrink-0"
                                  />
                                  Location of {seeker.name}
                              </button>
                          )
                        : lastAsked && (
                              <button
                                  type="button"
                                  className={small}
                                  onClick={() => set({ from: lastAsked })}
                              >
                                  Where we asked last
                              </button>
                          )}
                    {!me.enabled && (
                        <button
                            type="button"
                            className={small}
                            disabled={busy}
                            onClick={() => void useGps()}
                        >
                            <LocateFixed
                                aria-hidden
                                className="size-4 shrink-0"
                            />
                            {busy ? "Finding…" : "Where we are now"}
                        </button>
                    )}
                    <button
                        type="button"
                        className={small}
                        onClick={() =>
                            pickOnMap(
                                "Tap where the seekers were",
                                (lat, lng) => set({ from: { lat, lng } }),
                            )
                        }
                    >
                        <MapPin aria-hidden className="size-4 shrink-0" />
                        Tap on the map
                    </button>
                </div>
                {problem && <Note>{problem}</Note>}
            </section>
            {to && from && !clueOf(value) && (
                <Note>Both places are the same, so this says nothing.</Note>
            )}
            {cut !== null && !counts && (
                <p role="status" className="text-[15px]">
                    Rules out <b>{Math.round(cut * 100)} %</b> of the map that
                    is left: all that is nearer to the place than to the
                    seekers.
                </p>
            )}
            {wrong && (
                <p role="alert" className="text-[15px] font-semibold">
                    The place must be farther from{" "}
                    {spot ? "you" : "your station"} than the seekers are. This
                    one would rule out where you are.
                </p>
            )}
        </>
    );
};

const TripSheet = ({
    id,
    onClose,
}: {
    id: string | null;
    onClose: () => void;
}) => {
    const curse = useStore(tripCurses).find((c) => c.id === id);
    const [trip, setTrip] = useState<Partial<Trip>>(() => curse?.trip ?? {});
    const hiding = useStore(hider).enabled;
    // A hider need not know where the seekers were
    const ready = !!trip.to && (hiding || !!clueOf(trip));
    return (
        <Sheet label="Mediocre Travel Agent" onDismiss={onClose}>
            <h2 className="flex items-center gap-2 text-[17px] font-semibold">
                <Plane aria-hidden className="size-5 shrink-0" />
                Mediocre Travel Agent
            </h2>
            <p className="text-[13px]">
                The place must be farther from the hiders than the seekers were.
                So the hiders are on the seekers&apos; side of the middle.
            </p>
            <TripFields
                value={trip}
                onChange={setTrip}
                playedAt={curse?.at ?? Infinity}
            />
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                <button type="button" className={actionClass} onClick={onClose}>
                    Cancel
                </button>
                {curse?.trip && (
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => {
                            saveTrip(curse.id, null);
                            onClose();
                        }}
                    >
                        Remove
                    </button>
                )}
                <button
                    type="button"
                    className={primaryClass}
                    disabled={!ready}
                    onClick={() => {
                        saveTrip(curse?.id ?? null, trip as Trip);
                        onClose();
                    }}
                >
                    {curse?.trip ? "Save" : "Add to map"}
                </button>
            </div>
        </Sheet>
    );
};

/** How a trip stands, in a few words. */
const stateText = (curse: Curse, hiding: boolean) =>
    !curse.trip
        ? "Place not added yet"
        : clueOf(curse.trip)
          ? "Counts on the map"
          : curse.trip.from
            ? "Says nothing, both places are the same"
            : hiding
              ? "The seekers still add where they were"
              : "Add where you were, then it counts";

/** The place of one curse, with a button to add or change it. */
export const TripLine = ({
    curse,
    onOpen,
}: {
    curse: Curse;
    onOpen?: () => void;
}) => {
    const hiding = useStore(hider).enabled;
    const { trip } = curse;
    return (
        <div className="flex items-center gap-2 rounded-md border border-border p-2 text-foreground">
            <Plane aria-hidden className="size-5 shrink-0" />
            <p className="min-w-0 flex-1 break-words text-[13px]">
                <b className="block text-[15px]">
                    {trip ? (trip.to.name ?? at(trip.to)) : "Travel agent"}
                </b>
                {stateText(curse, hiding)}
            </p>
            <button
                type="button"
                className={cn(
                    trip && clueOf(trip) ? actionClass : primaryClass,
                    "shrink-0 px-3 text-[13px]",
                )}
                onClick={() => {
                    onOpen?.();
                    editedTrip.set({ id: curse.id });
                }}
            >
                {!trip ? "Add place" : !trip.from && !hiding ? "Add" : "Change"}
            </button>
        </div>
    );
};

/** All of the round, below the questions; also for curses long over. */
export const TripList = () => {
    const list = useStore(tripCurses);
    if (list.length === 0) return null;
    return (
        <section
            aria-label="Mediocre Travel Agent"
            className="mx-2 my-1 flex flex-col gap-2"
        >
            {list.map((curse) => (
                <TripLine key={curse.id} curse={curse} />
            ))}
        </section>
    );
};

const VIOLET = "#7c3aed";

const overlaysOf = (list: Curse[], draft: Partial<Trip> | null): Overlay[] => {
    const search = stationSearch.get();
    const shown = list.filter((c) => {
        const clue = clueOf(c.trip ?? {}, c.id, c.at);
        // The hider's own zone in the endgame shows only what counts there
        return (
            !search?.hider ||
            (clue && zoneBasisOf(clue, search, hider.get()) === "spot")
        );
    });
    return [
        ...(draft ? [] : shown).flatMap(({ id, trip }): Overlay[] =>
            trip
                ? [
                      {
                          type: "point",
                          kind: "place",
                          id: `trip-${id}`,
                          lat: trip.to.lat,
                          lng: trip.to.lng,
                          color: VIOLET,
                          label: `Travel agent: ${trip.to.name ?? "their place"}`,
                      },
                  ]
                : [],
        ),
        ...(draft?.to
            ? [
                  {
                      type: "point",
                      kind: "place",
                      id: `trip-draft-${at(draft.to)}`,
                      lat: draft.to.lat,
                      lng: draft.to.lng,
                      color: VIOLET,
                      label: draft.to.name ?? "The place",
                      permanent: true,
                      from: draft.from,
                  } satisfies Overlay,
              ]
            : []),
    ];
};

/** Draws the trips, says when one was added, and holds the open one. */
export const TripWatch = () => {
    const list = useStore(tripCurses);
    const clues = useStore(tripClues);
    const draft = useStore(draftTrip);
    const edited = useStore(editedTrip);
    const search = useStore(stationSearch);
    const known = useRef<Set<number> | null>(null);

    // The side of a draft which would go
    const [gone, setGone] = useState<Area | null>(null);
    useEffect(() => {
        setGone(null);
        const clue = draft && clueOf(draft);
        const mapData = mapGeoJSON.get() as MapArea | null;
        if (!clue || !mapData) return;
        const controller = new AbortController();
        computeQuestionArea(
            { ...clue, data: { ...clue.data, warmer: false } } as any,
            mapData,
            controller.signal,
        )
            .then((area) => !controller.signal.aborted && setGone(area))
            .catch(() => {});
        return () => controller.abort();
    }, [JSON.stringify(draft)]);

    useEffect(() => {
        const next = overlaysOf(list, draft);
        if (gone) {
            next.unshift({
                type: "area",
                id: "trip-gone",
                area: gone,
                fill: VIOLET,
                fillOpacity: 0.2,
                stroke: VIOLET,
                dashed: true,
                label: "Ruled out",
            });
        }
        mapOverlays.setKey("trips", next.length ? next : undefined);
    }, [list, draft, gone, search]);
    useEffect(() => () => mapOverlays.setKey("trips", undefined), []);

    useEffect(() => {
        const before = known.current;
        known.current = new Set(clues.map((q) => q.key));
        if (!before || clues.every((q) => before.has(q.key))) return;
        const fresh = tripCurses.get().find((c) => {
            const clue = clueOf(c.trip ?? {}, c.id, c.at);
            return clue && !before.has(clue.key);
        });
        if (!fresh || ownTrips.has(fresh.id)) return;
        noticeToast(Plane, "Map updated", {
            detail: "The travel agent's place counts now",
            sentence:
                "The place of the Mediocre Travel Agent was added and counts on the map now.",
            autoClose: 8000,
        });
    }, [clues]);

    // Gone with the round
    const id = edited?.id;
    if (!edited || (id && !records.get()[`q:curse-${id}`])) return null;
    return (
        <TripSheet
            key={id}
            id={edited.id}
            onClose={() => editedTrip.set(null)}
        />
    );
};
