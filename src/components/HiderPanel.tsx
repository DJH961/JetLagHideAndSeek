import { useStore } from "@nanostores/react";
import {
    ClipboardPaste,
    Crosshair,
    LocateFixed,
    MapPin,
    TriangleAlert,
} from "lucide-react";
import { atom } from "nanostores";
import { useEffect, useMemo, useState } from "react";

import {
    hidingRadius,
    hidingRadiusUnits,
    questionFinishedMapData,
    questions,
} from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { asks, replies } from "@/lib/game/ledger";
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
import { parseCoordinates } from "@/lib/parseCoordinates";
import { isHiderEndgame } from "@/lib/searchStation";
import { clockTick, endgame, serverNow } from "@/lib/share/endgame";
import { LOCATION_FRESH_MS, players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { AnswerTimer } from "./game/AnswerTimer";
import { CardsLine } from "./game/CardReminder";
import { HoldControls } from "./game/HoldControls";
import { actionClass, boxClass, checkClass, inputClass } from "./hider/styles";
import {
    currentPosition,
    nearestStation,
    pickOnMap,
    stationOf,
    stopsOf,
    useStationList,
} from "./hider/useStationList";
import { KeepScreenOn } from "./KeepScreenOn";
import { ShowMyZone } from "./stations/ShowMyZone";
import { Segmented } from "./ui/segmented";

ensureHiderController();

const ENDGAME: { value: HiderState["endgame"]; label: string }[] = [
    { value: "auto", label: "Auto" },
    { value: "on", label: "Always" },
    { value: "off", label: "Never" },
];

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

/** Since when a spot is wanted after choosing a station; null for later. */
const spotWanted = atom<number | null>(0);

type Station = NonNullable<HiderState["station"]>;

const chooseStop = (stop: Station) => {
    // The field goes away while in use, which would keep the sheet at its size
    // for typing
    (document.activeElement as HTMLElement | null)?.blur();
    spotWanted.set(Date.now());
    setStation(stop);
};

interface Choice {
    name: string;
    stops: Station[];
    /** The stop closest to where the hider looked. */
    nearest?: string;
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

    /** A station with several stops, waiting for the exact one. */
    const [choice, setChoice] = useState<Choice | null>(null);

    const choose = (wanted: Choice) => {
        setSearch("");
        if (wanted.stops.length > 1) return setChoice(wanted);
        chooseStop(wanted.stops[0]);
    };

    useEffect(() => {
        if (!near || !stations) return;
        const found = nearestStation(stations, near);
        const place = stations.find((p) =>
            stopsOf(p).some((stop) => stop.id === found?.id),
        );
        if (found && place) {
            const { name } = stationOf(place);
            choose({ name, stops: stopsOf(place), nearest: found.id });
        } else {
            setProblem("No stations found. Check the types under Stations.");
        }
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
    useEffect(() => {
        setChanging(false);
        setChoice(null);
    }, [station]);

    if (choice) {
        return (
            <section className="flex flex-col gap-2">
                <h3 className="break-words text-[15px] font-semibold">
                    Which stop at {choice.name || "this station"} exactly?
                </h3>
                <div className="flex flex-wrap gap-2">
                    {choice.stops.map((stop) => (
                        <button
                            key={stop.id}
                            type="button"
                            className={cn(actionClass, "grow")}
                            onClick={() => {
                                chooseStop(stop);
                                setChoice(null);
                                setChanging(false);
                            }}
                        >
                            {stop.detail}
                            {stop.id === choice.nearest && " (nearest)"}
                        </button>
                    ))}
                </div>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => setChoice(null)}
                >
                    Back
                </button>
            </section>
        );
    }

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
                        <li key={match.id}>
                            <button
                                type="button"
                                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-1 text-left text-[15px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() => choose(match)}
                            >
                                <b className="min-w-0 break-words">
                                    {match.name || "Unnamed stop"}
                                </b>
                                <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                                    {state.spot &&
                                        distanceText(metres(state.spot, match))}
                                    {match.stops.length > 1 &&
                                        ` ${match.stops.length} stops`}
                                </span>
                            </button>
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
    const wanted = useStore(spotWanted);
    const [open, setOpen] = useState(false);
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
    /** The last step of choosing a station. */
    const asking =
        !!state.station &&
        wanted !== null &&
        !(spot && spot.updatedAt >= wanted);
    const expanded = asking || open;

    return (
        <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                    <h3 className="text-[15px] font-semibold">
                        {asking ? "Where exactly are you?" : "Your spot"}
                    </h3>
                    <p className="break-words text-[13px] tabular-nums text-muted-foreground">
                        {spot
                            ? `Updated ${ago(spot.updatedAt)}${follow ? ", following GPS" : ""}`
                            : "Not set yet."}
                        {expanded &&
                            spot &&
                            `: ${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}`}
                    </p>
                </div>
                {!asking && (
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0")}
                        aria-expanded={open}
                        onClick={() => setOpen(!open)}
                    >
                        {open ? "Done" : spot ? "Update" : "Set"}
                    </button>
                )}
            </div>
            {asking && (
                <p className="text-[13px]">
                    Questions asked from inside your zone count from this spot.
                    It stays on this phone.
                </p>
            )}
            {expanded && (
                <>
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
                </>
            )}
            {asking && (
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => spotWanted.set(null)}
                >
                    Later
                </button>
            )}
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

type View = "place" | "play" | "endgame";

/** The parts of a round, in order; each shows only what it needs. */
const VIEWS: { value: View; label: string }[] = [
    { value: "place", label: "Hiding place" },
    { value: "play", label: "Hiding" },
    { value: "endgame", label: "Endgame" },
];

/** Questions waiting for an answer; one tap opens them. */
function ToAnswer() {
    const waiting = useStore(asks).length > useStore(replies).length;
    return waiting ? (
        <AnswerTimer />
    ) : (
        <p className="text-[15px] text-muted-foreground">
            No question to answer right now.
        </p>
    );
}

/** Which location answers; the right one is chosen by itself. */
function EndgameChoice({
    state,
    basis,
}: {
    state: HiderState;
    basis: string;
}) {
    return (
        <section className="flex flex-col gap-1">
            <h3 className="text-[15px] font-semibold">
                Answer from your exact spot
            </h3>
            <Segmented
                label="Answer from your exact spot"
                value={state.endgame}
                options={ENDGAME}
                onChange={setEndgame}
            />
            <p className="text-[13px]" role="status">{basis}</p>
        </section>
    );
}

export function HiderPanel() {
    const inRoom = !!useStore(room);
    const state = useStore(hider);
    const list = useStore(questions);
    const radius = useStore(hidingRadius);
    const unit = useStore(hidingRadiusUnits);
    const mask = useStore(questionFinishedMapData);
    const seekers = useStore(endgame);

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

    const wanted = useStore(spotWanted);
    const near = isHiderEndgame(state, list, radius, unit, seekers.length);
    // Also after choosing the station, until the spot is set or put off
    const settingUp =
        !state.station ||
        (wanted !== null && !(state.spot && state.spot.updatedAt >= wanted));
    /** What is needed now; the hider may look at the rest any time. */
    const due: View = settingUp ? "place" : near ? "endgame" : "play";
    const [view, setView] = useState<View>(due);
    useEffect(() => setView(due), [due]);

    const warnings = (
        <>
            {outside > 0 && (
                <Warning>
                    Your spot is {distanceText(outside)} outside your hiding
                    zone.
                </Warning>
            )}
            {needsSpot && (
                <Warning>
                    Endgame needs your exact spot. Set it under{" "}
                    {view === "play" ? "Hiding place" : "Your spot"}.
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
        </>
    );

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
                    <Segmented
                        label="Part of the game"
                        value={view}
                        options={VIEWS}
                        onChange={setView}
                    />
                    {warnings}
                    {view === "place" && (
                        <>
                            <StationSection state={state} inRoom={inRoom} />
                            {state.station && (
                                <>
                                    <SpotSection state={state} />
                                    <KeepScreenOn />
                                </>
                            )}
                            <p className="text-[13px] text-muted-foreground">
                                Your station and spot stay on this phone.
                            </p>
                        </>
                    )}
                    {view === "play" && (
                        <>
                            <ToAnswer />
                            <CardsLine />
                            <HoldControls />
                        </>
                    )}
                    {view === "endgame" && (
                        <>
                            <ShowMyZone />
                            {!near && (
                                <p className="text-[15px]">
                                    The endgame starts once seekers are in your
                                    zone. You then stay where you are.
                                </p>
                            )}
                            <SpotSection state={state} />
                            <EndgameChoice
 state={state}
 basis={basisSentence(list, state, radius, unit)} />
                            {inRoom && <RoomNotes />}
                        </>
                    )}
                </>
            )}
        </div>
    );
}

export default HiderPanel;
