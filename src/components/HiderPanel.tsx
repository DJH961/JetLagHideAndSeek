import { useStore } from "@nanostores/react";
import {
    ClipboardPaste,
    Crosshair,
    LocateFixed,
    MapPin,
    TriangleAlert,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { panelSize } from "@/lib/appearance";
import {
    hidingRadius,
    hidingRadiusUnits,
    questionFinishedMapData,
    questions,
} from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { hider, type HiderState } from "@/lib/hider";
import {
    basisSentence,
    ensureHiderController,
    followGps,
    gpsError,
    isZoneEliminated,
    metres,
    metresOutsideZone,
    rulingOutQuestions,
    setEndgame,
    setSpot,
    setStation,
    spotQuestions,
} from "@/lib/hiderController";
import { mapPick } from "@/lib/mapOverlays";
import { parseCoordinates } from "@/lib/parseCoordinates";
import { clockTick, serverNow } from "@/lib/share/endgame";
import { LOCATION_FRESH_MS, players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { actionClass, boxClass, checkClass, inputClass } from "./hider/styles";
import {
    nearestStation,
    stationOf,
    stopsOf,
    useStationList,
} from "./hider/useStationList";
import { KeepScreenOn } from "./KeepScreenOn";
import { ShowMyZone } from "./stations/ShowMyZone";

ensureHiderController();

const ENDGAME: [HiderState["endgame"], string, string][] = [
    ["auto", "Auto", "Spot only when seekers ask inside your zone."],
    ["on", "On", "Always answer from your spot."],
    ["off", "Off", "Always answer from your station."],
];

const currentPosition = () =>
    new Promise<{ lat: number; lng: number }>((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error("This device has no GPS."));
            return;
        }
        navigator.geolocation.getCurrentPosition(
            ({ coords }) =>
                resolve({ lat: coords.latitude, lng: coords.longitude }),
            (error) =>
                reject(
                    new Error(
                        error.code === 1
                            ? "Location access is blocked. Allow it in your browser settings."
                            : "No GPS position. Try again or tap on the map.",
                    ),
                ),
            { enableHighAccuracy: true, timeout: 20_000 },
        );
    });

const pickOnMap = (hint: string, then: (lat: number, lng: number) => void) => {
    // Half height leaves the map usable on phones
    panelSize.set("half");
    mapPick.setKey("pick", {
        hint,
        onPick: (lat, lng) => {
            mapPick.setKey("pick", undefined);
            then(lat, lng);
        },
    });
};

const ago = (time: number) => {
    const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
    if (seconds < 60) return "just now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
    return `${Math.floor(seconds / 3600)} h ago`;
};

const distanceText = (value: number) =>
    value < 1000
        ? formatDistance({ value: Math.round(value), unit: "meters" })
        : formatDistance({ value: value / 1000, unit: "kilometers" });

function Warning({ children }: { children: React.ReactNode }) {
    return (
        <p className="flex gap-2 rounded-md border border-destructive p-2 text-[15px]">
            <TriangleAlert
                className="mt-0.5 size-4 shrink-0 text-destructive"
                aria-hidden
            />
            <span>{children}</span>
        </p>
    );
}

function StationSection({
    state,
    inRoom,
}: {
    state: HiderState;
    inRoom: boolean;
}) {
    const { stations, error, reload } = useStationList();
    const [search, setSearch] = useState("");
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    /** A position waiting for the station list to arrive. */
    const [near, setNear] = useState<{ lat: number; lng: number } | null>(null);

    useEffect(() => {
        if (!near || !stations) return;
        const found = nearestStation(stations, near);
        if (found) setStation(found);
        else setProblem("No stations found. Check the types under Stations.");
        setNear(null);
    }, [near, stations]);

    const matches = useMemo(() => {
        const plain = (text: string) =>
            text
                .normalize("NFD")
                .replace(/\p{Diacritic}/gu, "")
                .toLowerCase();
        const wanted = plain(search.trim());
        if (!wanted || !stations) return [];
        const found = stations
            .map((place) => ({ ...stationOf(place), stops: stopsOf(place) }))
            .filter((s) => plain(s.name).includes(wanted));
        const { spot } = state;
        if (spot) found.sort((a, b) => metres(spot, a) - metres(spot, b));
        return found;
    }, [search, stations, state.spot]);

    const nearestToMe = async () => {
        setBusy(true);
        setProblem(null);
        try {
            setNear(await currentPosition());
        } catch (e) {
            setProblem((e as Error).message);
        }
        setBusy(false);
    };

    const { station } = state;
    const [changing, setChanging] = useState(false);
    useEffect(() => setChanging(false), [station]);

    if (station && !changing) {
        return (
            <section className="flex items-center justify-between gap-2">
                <div className="min-w-0 break-words leading-tight">
                    <h3 className="text-[13px] text-muted-foreground">
                        Your station
                    </h3>
                    <p className="text-[15px]">
                        <b className="block">
                            {station.name || "Unnamed stop"}
                        </b>
                        {station.detail && (
                            <span className="text-[13px] text-muted-foreground">
                                {station.detail}
                            </span>
                        )}
                    </p>
                </div>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => {
                        // Its other locations are the likely choice
                        setSearch(station.name);
                        setChanging(true);
                    }}
                >
                    Change
                </button>
            </section>
        );
    }

    return (
        <section className="flex flex-col gap-2">
            <h3 className="text-[15px] font-semibold">Your station</h3>
            {!station && (
                <p className="text-[15px]">
                    Choose the exact stop where you arrived. You then get the
                    answer to every question
                    {inRoom && " and the endgame warning"}.
                </p>
            )}
            <div className="grid grid-cols-2 gap-2">
                <button
                    type="button"
                    className={actionClass}
                    onClick={nearestToMe}
                    disabled={busy || near !== null}
                >
                    <LocateFixed className="size-4" aria-hidden />
                    {busy || near ? "Finding…" : "Nearest to me"}
                </button>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() =>
                        pickOnMap(
                            "Tap the stop where you arrived",
                            (lat, lng) => setNear({ lat, lng }),
                        )
                    }
                >
                    <MapPin className="size-4" aria-hidden />
                    Tap on the map
                </button>
            </div>
            {station && (
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => setChanging(false)}
                >
                    Keep {station.name || "Unnamed stop"}
                </button>
            )}
            <input
                type="search"
                className={inputClass}
                placeholder="Search station by name"
                aria-label="Search station by name"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
            />
            {problem && <Warning>{problem}</Warning>}
            {error ? (
                <div className="flex items-center justify-between gap-2">
                    <p className="text-[13px]" role="status">
                        Could not load stations. {error}
                    </p>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={reload}
                    >
                        Retry
                    </button>
                </div>
            ) : (
                !stations && (
                    <p
                        className="text-[13px] text-muted-foreground"
                        role="status"
                    >
                        Loading stations…
                    </p>
                )
            )}
            {search.trim() && stations && (
                <ul className="flex flex-col divide-y divide-border">
                    {matches.slice(0, 20).map((match) => (
                        <li key={match.id} className="py-1">
                            <p className="flex justify-between gap-2 px-1 pt-1 text-[15px]">
                                <b className="min-w-0 break-words">
                                    {match.name || "Unnamed stop"}
                                </b>
                                {state.spot && (
                                    <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                                        {distanceText(
                                            metres(state.spot, match),
                                        )}
                                    </span>
                                )}
                            </p>
                            {match.stops.length > 1 && (
                                <p className="px-1 text-[13px] text-muted-foreground">
                                    Where exactly did you arrive?
                                </p>
                            )}
                            <div className="flex flex-wrap gap-2 py-1">
                                {match.stops.map((stop) => (
                                    <button
                                        key={stop.id}
                                        type="button"
                                        className={actionClass}
                                        onClick={() => {
                                            // The field goes away while in
                                            // use, which would keep the sheet
                                            // at its size for typing
                                            (
                                                document.activeElement as HTMLElement | null
                                            )?.blur();
                                            setStation(stop);
                                            setSearch("");
                                        }}
                                    >
                                        {stop.detail}
                                    </button>
                                ))}
                            </div>
                        </li>
                    ))}
                    {matches.length === 0 && (
                        <li className="py-2 text-[13px]">
                            No station with that name.
                        </li>
                    )}
                    {matches.length > 20 && (
                        <li className="py-2 text-[13px] text-muted-foreground">
                            {matches.length - 20} more. Type more of the name.
                        </li>
                    )}
                </ul>
            )}
        </section>
    );
}

/** Three in a row, the text wrapping where it must. */
const spotButton = cn(actionClass, "flex-auto gap-1.5 px-2 text-[13px]");

function SpotSection({ state }: { state: HiderState }) {
    const follow = useStore(followGps);
    const error = useStore(gpsError);
    const [pasted, setPasted] = useState("");
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    /** The field is only needed when pasting doesn't work. */
    const [typing, setTyping] = useState(false);
    const [, setTick] = useState(0);

    useEffect(() => {
        const timer = setInterval(() => setTick((n) => n + 1), 15_000);
        return () => clearInterval(timer);
    }, []);

    const useGps = async () => {
        setBusy(true);
        setProblem(null);
        try {
            const here = await currentPosition();
            setSpot(here.lat, here.lng);
        } catch (e) {
            setProblem((e as Error).message);
        }
        setBusy(false);
    };

    const applyText = (text: string) => {
        const found = parseCoordinates(text);
        if (!found) {
            setTyping(true);
            setProblem(
                "No coordinates found. Paste something like 49.61, 6.13 or a map link.",
            );
            return;
        }
        setProblem(null);
        setPasted("");
        setTyping(false);
        setSpot(found.lat, found.lng);
    };

    const paste = async () => {
        try {
            applyText(await navigator.clipboard.readText());
        } catch {
            setTyping(true);
            setProblem("Could not read the clipboard. Paste into the field.");
        }
    };

    const { spot } = state;

    return (
        <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline gap-x-2">
                <h3 className="text-[15px] font-semibold">Your spot</h3>
                <p className="min-w-0 text-[13px] tabular-nums">
                    {spot
                        ? `${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}, updated ${ago(spot.updatedAt)}`
                        : "Not set yet."}
                </p>
            </div>
            <div className="flex flex-wrap gap-2">
                <button
                    type="button"
                    className={spotButton}
                    onClick={useGps}
                    disabled={busy}
                >
                    <Crosshair className="size-4 shrink-0" aria-hidden />
                    {busy ? "Finding…" : "Use GPS"}
                </button>
                <button
                    type="button"
                    className={spotButton}
                    onClick={() => pickOnMap("Tap where you are", setSpot)}
                >
                    <MapPin className="size-4 shrink-0" aria-hidden />
                    Tap on the map
                </button>
                <button type="button" className={spotButton} onClick={paste}>
                    <ClipboardPaste className="size-4 shrink-0" aria-hidden />
                    Paste
                </button>
            </div>
            {typing && (
                <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (pasted.trim()) applyText(pasted);
                    }}
                >
                    <input
                        className={inputClass}
                        placeholder="49.61, 6.13 or map link"
                        aria-label="Coordinates or map link"
                        value={pasted}
                        onChange={(e) => setPasted(e.target.value)}
                    />
                    <button type="submit" className={actionClass}>
                        Set
                    </button>
                </form>
            )}
            <label className={checkClass}>
                <input
                    type="checkbox"
                    className={boxClass}
                    checked={follow}
                    onChange={(e) => {
                        gpsError.set(null);
                        followGps.set(e.target.checked);
                    }}
                />
                Keep updating with GPS while this page is open
            </label>
            {(problem || error) && <Warning>{problem || error}</Warning>}
        </section>
    );
}

/** What the hider can expect from the endgame warning in a room. */
function RoomNotes() {
    const everyone = useStore(players);
    useStore(clockTick);
    const seekers = everyone.filter((p) => p.role === "seeker" && !p.isMe);
    const now = serverNow();
    const sharing = seekers.filter(
        (p) => p.location && now - p.location.at < LOCATION_FRESH_MS,
    ).length;

    return (
        <p className="text-[13px] text-muted-foreground">
            {seekers.length === 0
                ? "No seekers in the room yet."
                : `${sharing} of ${seekers.length} ${seekers.length === 1 ? "seeker shares their location" : "seekers share their location"}${sharing === 0 ? ", so there is no endgame warning" : ""}.`}
        </p>
    );
}

export function HiderPanel() {
    const inRoom = !!useStore(room);
    const state = useStore(hider);
    const list = useStore(questions);
    const radius = useStore(hidingRadius);
    const unit = useStore(hidingRadiusUnits);
    const mask = useStore(questionFinishedMapData);

    const eliminated = useMemo(
        () =>
            state.station
                ? isZoneEliminated(state.station, mask, radius, unit)
                : false,
        [state.station, mask, radius, unit],
    );

    const outside = metresOutsideZone(state, radius, unit);
    const needsSpot =
        !state.spot &&
        (state.endgame === "on" ||
            spotQuestions(list, state, radius, unit).length > 0);
    const culprits =
        eliminated && state.station
            ? rulingOutQuestions(state.station, list, radius, unit)
            : [];

    return (
        <div
            data-tutorial-id="hider-panel"
            className="flex flex-col gap-3 p-3 text-foreground"
        >
            {!state.enabled ? (
                <p className="text-[15px] text-muted-foreground">
                    Tap Seeker at the top of the map to become a hider and get
                    the answer to every question worked out for you.
                </p>
            ) : (
                <>
                    <ShowMyZone />
                    <StationSection state={state} inRoom={inRoom} />
                    {(state.station || state.endgame === "on") && (
                        <p className="text-[15px]" role="status">
                            {basisSentence(list, state, radius, unit)}
                        </p>
                    )}
                    {outside > 0 && (
                        <Warning>
                            Your spot is {distanceText(outside)} outside your
                            hiding zone.
                        </Warning>
                    )}
                    {needsSpot && (
                        <Warning>
                            Endgame needs your exact spot. Set it below.
                        </Warning>
                    )}
                    {eliminated && (
                        <Warning>
                            {culprits.length > 0
                                ? `The answer to ${culprits.join(" and ")} rules out your station.`
                                : "The answers so far rule out your station."}{" "}
                            Check the answers you gave.
                        </Warning>
                    )}

                    <SpotSection state={state} />

                    <details>
                        <summary className="min-h-11 cursor-pointer content-center text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            Endgame answers:{" "}
                            <b>
                                {
                                    ENDGAME.find(
                                        ([value]) => value === state.endgame,
                                    )![1]
                                }
                            </b>
                        </summary>
                        <fieldset className="flex flex-col">
                            <legend className="sr-only">
                                Which location answers
                            </legend>
                            {ENDGAME.map(([value, name, explanation]) => (
                                <label key={value} className={checkClass}>
                                    <input
                                        type="radio"
                                        name="hider-endgame"
                                        className={boxClass}
                                        checked={state.endgame === value}
                                        onChange={() => setEndgame(value)}
                                    />
                                    <span>
                                        <b>{name}</b>
                                        <span className="block text-[13px] text-muted-foreground">
                                            {explanation}
                                        </span>
                                    </span>
                                </label>
                            ))}
                        </fieldset>
                    </details>

                    <div className="flex flex-col gap-2">
                        {inRoom && <RoomNotes />}
                        <p className="text-[13px] text-muted-foreground">
                            Your station and spot stay on this phone.
                        </p>
                        <KeepScreenOn />
                    </div>
                </>
            )}
        </div>
    );
}

export default HiderPanel;
