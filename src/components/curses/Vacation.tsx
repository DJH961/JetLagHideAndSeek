/** Curse of the Mediocre Travel Agent: choosing the place, and being there. */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { MapPin } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { distanceText } from "@/components/EndgameBanner";
import { GoogleMapsLink } from "@/components/GoogleMapsLink";
import { actionClass, inputClass } from "@/components/hider/styles";
import {
    currentPosition,
    pickOnMap,
    useStationList,
} from "@/components/hider/useStationList";
import { Note } from "@/components/share/parts";
import { here } from "@/lib/game/cursePlace";
import { setTools } from "@/lib/game/curses";
import { gameNow, second, sizeNow } from "@/lib/game/ledger";
import type { Curse, Place } from "@/lib/game/model";
import {
    findPublicPlaces,
    judgeTrip,
    rankTrips,
    seekersAt,
    spotsOf,
    stayMs,
    THERE_M,
    travelRange,
    type Trip,
    watchTime,
    wayToPlace,
} from "@/lib/game/travelAgent";
import { hider, hidesLocation } from "@/lib/hider";
import { mapOverlays, type Overlay } from "@/lib/mapOverlays";
import { parseCoordinates } from "@/lib/parseCoordinates";
import { players } from "@/lib/share/gameRoom";
import { cn } from "@/lib/utils";

import { type CustomShown, PlaceHidden } from "./parts";
import { Clock } from "./Tools";

type Spot = { lat: number; lng: number };

const SHOWN = 12;

const reasons = ({ away, detour, toStation, problem }: Trip) =>
    [
        problem,
        `${distanceText(away)} for them`,
        detour > 0 && `${distanceText(detour)} farther from you`,
        toStation !== null && `station ${distanceText(toStation)}`,
    ]
        .filter(Boolean)
        .join(", ");

/** Which place to send; null while none is chosen or none is allowed. */
export const VacationPicker = ({
    onChange,
    hide,
}: {
    onChange: (place: Place | null) => void;
    hide: CustomShown;
}) => {
    const { station, spot } = useStore(hider);
    const secret = useStore(hidesLocation);
    const me = spot ?? station;
    const list = useStore(players);
    const size = useStore(sizeNow);
    useStore(second);
    const range = travelRange(size);
    const live = seekersAt(list, gameNow());
    // Fixed once the list is open, so that places do not jump about
    const [base, setBase] = useState<(Spot & { tapped?: boolean }) | null>(
        live && !live.old ? { lat: live.lat, lng: live.lng } : null,
    );
    const { stations } = useStationList();
    const [places, setPlaces] = useState<(Place & { kind?: string })[] | null>(
        null,
    );
    const [failed, setFailed] = useState(false);
    const [own, setOwn] = useState<Place | null>(null);
    const [name, setName] = useState("");
    const [pasted, setPasted] = useState("");
    const [chosen, setChosen] = useState<Place | null>(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!base) return;
        const controller = new AbortController();
        setPlaces(null);
        setFailed(false);
        findPublicPlaces(base, range, controller.signal).then(
            (found) => !controller.signal.aborted && setPlaces(found),
            () => {
                if (controller.signal.aborted) return;
                setPlaces([]);
                setFailed(true);
            },
        );
        return () => controller.abort();
    }, [base, range, attempt]);

    const trips = useMemo(() => {
        if (!base || !me) return [];
        const judge = (place: Place & { kind?: string }) =>
            judgeTrip(place, {
                me,
                seekers: base,
                range,
                stations: spotsOf(stations),
            });
        return rankTrips((places ?? []).map(judge))
            .filter((t) => !t.problem)
            .slice(0, SHOWN);
    }, [base, me, places, stations, range]);
    const ownTrip =
        own && base && me
            ? judgeTrip(own, {
                  me,
                  seekers: base,
                  range,
                  stations: spotsOf(stations),
              })
            : null;
    const choose = (place: Place | null) => {
        setChosen(place);
        onChange(
            place && {
                name: place.name,
                lat: +place.lat.toFixed(5),
                lng: +place.lng.toFixed(5),
            },
        );
    };
    const useOwn = (at: Spot, called = name.trim() || "The marked place") => {
        const place = { ...at, name: called };
        setOwn(place);
        const fine =
            base &&
            me &&
            !judgeTrip(place, { me, seekers: base, range }).problem;
        choose(fine ? place : null);
    };

    // On the hider's own map only
    useEffect(() => {
        // The places would point away from the hider
        if (!base || secret) return;
        const shown: Overlay[] = [
            {
                type: "area",
                id: "vacation-range",
                area: turf.circle([base.lng, base.lat], range, {
                    units: "meters",
                    steps: 48,
                }),
                fill: "#0ea5e9",
                fillOpacity: 0.12,
                stroke: "#0ea5e9",
                dashed: true,
                label: "In reach",
            },
            ...trips.map(
                (t): Overlay => ({
                    type: "point",
                    kind: "place",
                    id: `vacation-${t.name}`,
                    lat: t.lat,
                    lng: t.lng,
                    label: t.name,
                }),
            ),
        ];
        mapOverlays.setKey("curses", shown);
        return () => mapOverlays.setKey("curses", undefined);
    }, [base, trips, secret]);

    const tapSeekers = (
        <button
            type="button"
            className={actionClass}
            onClick={() => {
                hide(true);
                pickOnMap("Tap where the seekers are", (lat, lng) => {
                    setBase({ lat, lng, tapped: true });
                    choose(null);
                    hide(false);
                });
            }}
        >
            <MapPin aria-hidden className="size-4" />
            Tap where they are
        </button>
    );
    if (secret) return <PlaceHidden />;
    if (!me) {
        return (
            <p className="text-[15px] font-semibold">
                Choose your station first.
            </p>
        );
    }
    if (!base) {
        return (
            <>
                <p className="text-[15px]">
                    {live
                        ? "The seekers' location is old. Ask them where they are."
                        : "The seekers share no location. Ask them where they are."}
                </p>
                {tapSeekers}
            </>
        );
    }
    const choice = (trip: Trip) => (
        <label
            key={`${trip.name}${trip.lat}`}
            className="flex min-h-11 cursor-pointer items-center gap-2 py-1"
        >
            <input
                type="radio"
                name="vacation"
                className="size-5 shrink-0 accent-primary"
                disabled={!!trip.problem}
                checked={chosen?.lat === trip.lat && chosen.lng === trip.lng}
                onChange={() => choose(trip)}
            />
            <span className="min-w-0 flex-1 break-words text-[15px] leading-tight">
                <b className="font-semibold">{trip.name}</b>
                {trip.kind && `, ${trip.kind}`}
                <span className="block text-[13px] text-muted-foreground">
                    {reasons(trip)}
                </span>
            </span>
        </label>
    );
    return (
        <>
            <p className="text-[13px] text-muted-foreground">
                Within {distanceText(range)} of{" "}
                {base.tapped ? "the point you tapped" : (live?.name ?? "them")}{" "}
                and farther from you. Best first. Not while they are on transit.
            </p>
            {places === null ? (
                <Note>Looking for places…</Note>
            ) : (
                trips.length === 0 && (
                    <p role="status" className="text-[15px]">
                        {failed
                            ? "The map server does not reply. Tap or paste a place below."
                            : "Nothing found which is allowed. Tap or paste a place below."}
                    </p>
                )
            )}
            {trips.length > 0 && (
                <div
                    role="radiogroup"
                    aria-label="Places"
                    className="flex max-h-[32dvh] flex-col divide-y divide-border overflow-y-auto"
                >
                    {trips.map(choice)}
                </div>
            )}
            {ownTrip && choice(ownTrip)}
            <input
                className={inputClass}
                aria-label="Coordinates or a map link"
                placeholder="Paste coordinates or a map link"
                value={pasted}
                onChange={(e) => {
                    setPasted(e.target.value);
                    const at = parseCoordinates(e.target.value);
                    if (at) useOwn(at);
                }}
            />
            {own && (
                <input
                    className={inputClass}
                    aria-label="Name of your place"
                    placeholder="Name of your place"
                    maxLength={60}
                    value={name}
                    onChange={(e) => {
                        setName(e.target.value);
                        useOwn(own, e.target.value.trim() || undefined);
                    }}
                />
            )}
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:px-2">
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => {
                        hide(true);
                        pickOnMap(
                            "Tap the place for their holiday",
                            (lat, lng) => {
                                useOwn({ lat, lng });
                                hide(false);
                            },
                        );
                    }}
                >
                    <MapPin aria-hidden className="size-4" />
                    Tap a place
                </button>
                {failed ? (
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => setAttempt((n) => n + 1)}
                    >
                        Search again
                    </button>
                ) : (
                    tapSeekers
                )}
            </div>
        </>
    );
};

/** Where to, how far, and how long they have been there. */
export const VacationStatus = ({
    curse,
    hiding,
}: {
    curse: Curse;
    hiding: boolean;
}) => {
    useStore(second);
    const size = useStore(sizeNow);
    const [sure, setSure] = useState(false);
    const [at, setAt] = useState<Spot | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const place = curse.place;
    if (!place) return null;
    const away = hiding ? null : wayToPlace(curse, here() ?? at);
    const there = away !== null && away <= THERE_M;
    const started = !!curse.tools?.arrived;
    const { ms } = watchTime(curse.tools, gameNow());
    const arrive = (byHand: boolean) =>
        setTools(curse.id, {
            arrived: byHand ? "hand" : "gps",
            since: Math.round(gameNow()),
            spent: 0,
        });
    const check = async () => {
        setProblem(null);
        try {
            setAt(await currentPosition());
        } catch (e) {
            setProblem((e as Error).message);
        }
    };
    return (
        <>
            <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 break-words text-[17px] font-semibold">
                    {place.name}
                    {away !== null && (
                        <span className="block text-[15px] font-normal tabular-nums">
                            {there
                                ? "You are there"
                                : `${distanceText(away)} away`}
                        </span>
                    )}
                </p>
                <GoogleMapsLink
                    at={place}
                    name={place.name}
                    label="Maps"
                    className="shrink-0"
                />
            </div>
            {started ? (
                <>
                    <Clock
                        curse={curse}
                        target={stayMs(size)}
                        label={
                            curse.tools?.arrived === "hand"
                                ? "There, without GPS"
                                : "There"
                        }
                        hiding={hiding}
                        mayStart={there || curse.tools?.arrived === "hand"}
                    />
                    {!there && away !== null && ms < stayMs(size) && (
                        <p role="alert" className="text-[15px] font-semibold">
                            Go back to the place until the time is up.
                        </p>
                    )}
                </>
            ) : hiding ? (
                <Note>They are on their way.</Note>
            ) : (
                <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                    {there ? (
                        <button
                            type="button"
                            className={cn(
                                actionClass,
                                "border-primary bg-primary text-primary-foreground",
                            )}
                            onClick={() => arrive(false)}
                        >
                            Start the holiday
                        </button>
                    ) : (
                        <>
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => void check()}
                            >
                                Check position
                            </button>
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() =>
                                    sure ? arrive(true) : setSure(true)
                                }
                                onBlur={() => setSure(false)}
                            >
                                {sure ? "Really there?" : "We are here"}
                            </button>
                        </>
                    )}
                </div>
            )}
            {problem && <Note>{problem}</Note>}
        </>
    );
};
