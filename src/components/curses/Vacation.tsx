/** Curse of the Mediocre Travel Agent: choosing the place, and being there. */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { MapPin } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { distanceText } from "@/components/EndgameBanner";
import { GoogleMapsLink } from "@/components/GoogleMapsLink";
import { actionClass, inputClass } from "@/components/hider/styles";
import {
    currentPosition,
    pickOnMap,
    useStationList,
} from "@/components/hider/useStationList";
import { Note } from "@/components/share/parts";
import { colorblindMode } from "@/lib/appearance";
import {
    hidingRadiusUnits,
    leafletMapContext,
    trainStations,
} from "@/lib/context";
import { here } from "@/lib/game/cursePlace";
import { setTools } from "@/lib/game/curses";
import { gameNow, second, sizeNow } from "@/lib/game/ledger";
import type { Curse, Place } from "@/lib/game/model";
import {
    findPublicPlaces,
    judgeTrip,
    rankTrips,
    ruledOutBy,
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
import { zoneRadius } from "@/lib/zoneRadius";

import { type CustomShown, PlaceHidden, WhichSeeker } from "./parts";
import { PreviewMap } from "./PreviewMap";
import { Clock } from "./Tools";

type Spot = { lat: number; lng: number };

const SHOWN = 12;

const reasons = ({ away, toStation, problem }: Trip) =>
    [
        problem,
        `${distanceText(away)} to go`,
        toStation !== null && `${distanceText(toStation)} from a station`,
    ]
        .filter(Boolean)
        .join(", ");

/** As planning draws an answer: what stays is blue, the rest grey. */
const sidesOf = (
    seekers: Spot,
    place: Spot,
    colorblind: boolean,
): Overlay[] => [
    {
        type: "area",
        id: "vacation-out",
        area: ruledOutBy(seekers, place),
        fill: "#6B7280",
        fillOpacity: 0.45,
        stroke: "#6B7280",
        dashed: true,
        label: "Ruled out",
    },
    {
        type: "area",
        id: "vacation-in",
        area: ruledOutBy(place, seekers),
        fill: "#0072B2",
        fillOpacity: 0.3,
        stroke: "#0072B2",
        strong: true,
        label: "Still possible",
        pattern: colorblind ? "diagonal" : undefined,
    },
];

const reachOf = (seekers: Spot, range: number): Overlay => ({
    type: "area",
    id: "vacation-range",
    area: turf.circle([seekers.lng, seekers.lat], range, {
        units: "meters",
        steps: 48,
    }),
    fill: "#14202B",
    fillOpacity: 0,
    stroke: "#14202B",
    dashed: true,
});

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
    const [base, setBase] = useState<
        (Spot & { of?: string; name?: string }) | null
    >(
        live && !live.old
            ? {
                  lat: live.lat,
                  lng: live.lng,
                  of: live.clientId,
                  name: live.name,
              }
            : null,
    );
    // One of them may only just have opened the app again
    useEffect(() => {
        if (base || !live || live.old) return;
        setBase({
            lat: live.lat,
            lng: live.lng,
            of: live.clientId,
            name: live.name,
        });
    }, [base, live?.old, live?.clientId]);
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
    const colorblind = useStore(colorblindMode);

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

    // Those left by the answers so far, if this phone has worked them out
    const open = useStore(trainStations);
    const radius = turf.convertLength(
        useStore(zoneRadius),
        useStore(hidingRadiusUnits),
        "meters",
    );
    const possible = useMemo(() => {
        const ids = new Set(open.map((s) => s.properties.properties.id));
        const fitting = (stations ?? []).filter((s) =>
            ids.has(s.properties.id),
        );
        return spotsOf(fitting.length ? fitting : stations);
    }, [open, stations]);

    const trips = useMemo(() => {
        if (!base || !me) return [];
        const judge = (place: Place & { kind?: string }) =>
            judgeTrip(place, {
                me,
                seekers: base,
                range,
                stations: spotsOf(stations),
                possible,
                radius,
            });
        return rankTrips((places ?? []).map(judge))
            .filter((t) => !t.problem)
            .slice(0, SHOWN);
    }, [base, me, places, stations, range, possible, radius]);
    const ownTrip =
        own && base && me
            ? judgeTrip(own, {
                  me,
                  seekers: base,
                  range,
                  stations: spotsOf(stations),
                  possible,
                  radius,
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

    // The look of it is what decides, so it comes into view
    const preview = useRef<HTMLElement>(null);
    useEffect(() => {
        preview.current?.scrollIntoView({ block: "nearest" });
    }, [chosen]);

    // On the hider's own map only
    useEffect(() => {
        // The places would point away from the hider
        if (!base || secret) return;
        const shown: Overlay[] = [
            ...(chosen ? sidesOf(base, chosen, colorblind) : []),
            reachOf(base, range),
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
    }, [base, trips, secret, chosen, colorblind]);

    /** The sheet makes room; a tap there is a place of one's own. */
    const showOnMap = () => {
        if (!base) return;
        hide(true);
        pickOnMap(
            "Tap another place, or cancel.",
            (lat, lng) => {
                useOwn({ lat, lng });
                hide(false);
            },
        );
        const [west, south, east, north] = turf.bbox(
            turf.circle([base.lng, base.lat], range * 1.3, { units: "meters" }),
        );
        leafletMapContext.get()?.fitBounds(
            [
                [south, west],
                [north, east],
            ],
            {
                animate: false,
                paddingTopLeft: [0, 150],
                paddingBottomRight: [0, window.innerHeight / 2],
            },
        );
    };

    const tapSeekers = (
        <button
            type="button"
            className={actionClass}
            onClick={() => {
                hide(true);
                pickOnMap("Tap where the seekers are", (lat, lng) => {
                    setBase({ lat, lng });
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
            className="flex min-h-11 shrink-0 cursor-pointer items-center gap-2 py-1.5"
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
            {!trip.problem && possible.length > 0 && (
                <span className="shrink-0 text-right text-[13px] leading-tight text-muted-foreground">
                    <b className="block text-[17px] tabular-nums text-foreground">
                        {trip.left} of {possible.length}
                    </b>
                    stations fit
                </span>
            )}
        </label>
    );
    return (
        <>
            <WhichSeeker
                value={base.of}
                onChange={({ clientId, name, location }) => {
                    setBase({
                        lat: location!.lat,
                        lng: location!.lng,
                        of: clientId,
                        name: name || "Seeker",
                    });
                    choose(null);
                }}
            />
            <p className="text-[13px] text-muted-foreground">
                Within {distanceText(range)} of{" "}
                {base.name ?? "the point you tapped"} and farther from you. Not
                while they are on transit.
            </p>
            <p className="text-[15px]">
                <b>What it tells them:</b> you are nearer to them than to this
                place. The more stations still fit, the less they learn. Best
                first.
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
                    className="flex max-h-[32dvh] flex-col divide-y divide-border overflow-y-auto pr-3"
                >
                    {trips.map(choice)}
                </div>
            )}
            {ownTrip && choice(ownTrip)}
            {chosen && (
                <figure ref={preview} className="flex flex-col gap-1">
                    <PreviewMap
                        label="Show it on the big map"
                        around={{ ...base, metres: range }}
                        overlays={[
                            ...sidesOf(base, chosen, colorblind),
                            reachOf(base, range),
                            {
                                type: "point",
                                id: "seekers",
                                kind: "person",
                                lat: base.lat,
                                lng: base.lng,
                                label: base.name ?? "Seekers",
                                permanent: true,
                            },
                            {
                                type: "point",
                                id: "place",
                                kind: "place",
                                lat: chosen.lat,
                                lng: chosen.lng,
                                label: chosen.name,
                                permanent: true,
                            },
                        ]}
                        onOpen={showOnMap}
                    />
                    <figcaption className="text-[13px] text-muted-foreground">
                        What the seekers know then. Tap the map to see it large.
                    </figcaption>
                </figure>
            )}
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
                <GoogleMapsLink at={place} name={place.name} />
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
                                {sure ? "Yes, we are here" : "We are here"}
                            </button>
                        </>
                    )}
                </div>
            )}
            {problem && <Note>{problem}</Note>}
        </>
    );
};
