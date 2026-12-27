import { useStore } from "@nanostores/react";
import {
    BookOpen,
    ClipboardPaste,
    Crosshair,
    LocateFixed,
    MapPin,
    TriangleAlert,
} from "lucide-react";
import { atom } from "nanostores";
import { useEffect, useMemo, useState } from "react";

import { TEXT_BUTTON } from "@/components/cards/shared";
import {
    hidingRadiusUnits,
    mapGeoJSON,
    questionFinishedMapData,
    questions,
} from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { asks, houseRules, replies } from "@/lib/game/ledger";
import { hider, type HiderState, runningEndgame } from "@/lib/hider";
import {
    basisSentence,
    ensureHiderController,
    followGps,
    gpsError,
    isOffMap,
    isSentCurrent,
    isZoneEliminated,
    metres,
    metresOutsideZone,
    rulingOutQuestions,
    setSpot,
    setStation,
    spotQuestions,
    startEndgame,
    stopEndgame,
} from "@/lib/hiderController";
import { parseCoordinates } from "@/lib/parseCoordinates";
import { isHiderEndgame, showMyZone, stationSearch } from "@/lib/searchStation";
import { clockTick, endgame, serverNow } from "@/lib/share/endgame";
import { LOCATION_FRESH_MS, players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { zoneRadius } from "@/lib/zoneRadius";
import { automaticBasis, hasFixedBasis } from "@/maps/hiderAnswer";

import { timeText } from "./EndgameBanner";
import { AnswerTimer } from "./game/AnswerTimer";
import { CardsLine } from "./game/CardReminder";
import { HoldControls } from "./game/HoldControls";
import { RunningThermometers } from "./game/RunningThermometers";
import {
    actionClass,
    boxClass,
    checkClass,
    inputClass,
    primaryClass,
} from "./hider/styles";
import {
    currentPosition,
    nearestStation,
    pickOnMap,
    stationOf,
    stopsOf,
    useStationList,
} from "./hider/useStationList";
import { KeepScreenOn } from "./KeepScreenOn";
import { openRulebook } from "./rulebook/Rulebook";
import { ShowMyZone } from "./stations/ShowMyZone";
import { OwnStopLines } from "./stations/StopLines";
import { Segmented } from "./ui/segmented";

ensureHiderController();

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
    /** The stop closest to the hider, or to where they tapped. */
    nearest?: string;
    tapped?: boolean;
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
    const [near, setNear] = useState<{
        lat: number;
        lng: number;
        tapped?: boolean;
    } | null>(null);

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
            choose({
                name,
                stops: stopsOf(place),
                nearest: found.id,
                tapped: near.tapped,
            });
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
                {choice.stops.some((s) => / \d+ m /.test(s.detail ?? "")) && (
                    <p className="text-[13px] text-muted-foreground">
                        Metres are from the middle of the station.
                    </p>
                )}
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
                            {stop.id === choice.nearest &&
                                (choice.tapped
                                    ? " (nearest to your tap)"
                                    : " (nearest to you)")}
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
                    <OwnStopLines stations={stations} id={station.id} />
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
                            (lat, lng) => setNear({ lat, lng, tapped: true }),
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
                    In the endgame answers count from this spot. It stays on
                    this phone.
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
                            <Crosshair
                                className="size-4 shrink-0"
                                aria-hidden
                            />
                            {busy ? "Finding…" : "Use GPS"}
                        </button>
                        <button
                            type="button"
                            className={spotButton}
                            onClick={() =>
                                pickOnMap("Tap where you are", setSpot)
                            }
                        >
                            <MapPin className="size-4 shrink-0" aria-hidden />
                            Tap on the map
                        </button>
                        <button
                            type="button"
                            className={spotButton}
                            onClick={paste}
                        >
                            <ClipboardPaste
                                className="size-4 shrink-0"
                                aria-hidden
                            />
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
                    className={cn(TEXT_BUTTON, "min-h-11")}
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
                : `${sharing} of ${seekers.length} ${seekers.length === 1 ? "seeker shares their location" : "seekers share their location"}${sharing === 0 ? ", so start the endgame yourself" : ""}.`}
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

/** Start and stop of my endgame, which only this phone knows about. */
function EndgameChoice({
    state,
    basis,
    zone,
}: {
    state: HiderState;
    basis: string;
    /** Whether my zone is worth showing. */
    zone: boolean;
}) {
    const span = runningEndgame(state);
    const on = !!span;
    const viewing = !!useStore(stationSearch);
    return (
        <section className="flex flex-col gap-2">
            <div role="status" className="leading-tight">
                {span && (
                    <p className="text-[17px] font-semibold">
                        Endgame since {timeText(span.from)}:{" "}
                        {span.by === "hand"
                            ? "started by you"
                            : "seekers are in your zone"}
                    </p>
                )}
                <p className="text-[15px]">{basis}</p>
                {state.endgameStopped && (
                    <p className="text-[13px] text-muted-foreground">
                        Stopped by you until the seekers leave and come back.
                    </p>
                )}
            </div>
            {state.station && (
                <div className="flex gap-2">
                    <button
                        type="button"
                        className={cn(
                            on ? actionClass : primaryClass,
                            "flex-1",
                        )}
                        onClick={on ? stopEndgame : startEndgame}
                    >
                        {on ? "Stop endgame" : "Start endgame"}
                    </button>
                    {zone && !viewing && (
                        <button
                            type="button"
                            className={cn(actionClass, "flex-1")}
                            onClick={showMyZone}
                        >
                            Show my zone
                        </button>
                    )}
                </div>
            )}
        </section>
    );
}

export function HiderPanel() {
    const inRoom = !!useStore(room);
    const state = useStore(hider);
    const list = useStore(questions);
    const radius = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    const mask = useStore(questionFinishedMapData);
    const seekers = useStore(endgame);

    const gameArea = useStore(mapGeoJSON);
    const edge = useStore(houseRules).edge;
    const viewing = !!useStore(stationSearch);
    const answered = useStore(replies);

    const eliminated = useMemo(
        () =>
            state.station
                ? isZoneEliminated(
                      state.station,
                      mask,
                      radius,
                      unit,
                      gameArea,
                      edge,
                  )
                : false,
        [state.station, mask, radius, unit, gameArea, edge],
    );
    /** A hint only: seekers asking from my zone does not start anything. */
    const askedInside =
        !runningEndgame(state) &&
        !!state.station &&
        list.some(
            (q) =>
                q.data.answered === false &&
                !hasFixedBasis(q) &&
                !isSentCurrent(q, state) &&
                !answered.some((r) => r.key === q.key) &&
                automaticBasis(q, [state.station!], radius, unit) === "spot",
        );

    const outside = metresOutsideZone(state, radius, unit);
    const needsSpot =
        !state.spot &&
        (!!runningEndgame(state) ||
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
    // An endgame which comes and goes must not move the hider around
    const due: View = settingUp ? "place" : "play";
    const [view, setView] = useState<View>(due);
    useEffect(() => {
        setView(due);
    }, [due]);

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
                    Endgame needs your exact spot.{" "}
                    <button
                        type="button"
                        className="min-h-11 font-semibold underline underline-offset-4"
                        onClick={() =>
                            void currentPosition()
                                .then(({ lat, lng }) => setSpot(lat, lng))
                                .catch(() => setView("endgame"))
                        }
                    >
                        Use my GPS
                    </button>
                </Warning>
            )}
            {isOffMap(state.spot, gameArea, edge) && (
                <Warning>
                    Your spot is outside the game area, where hiding is not
                    allowed.
                </Warning>
            )}
            {askedInside && (
                <Warning>
                    Seekers asked from inside your zone. If they are there,
                    start the endgame first.{" "}
                    <button
                        type="button"
                        className="min-h-11 font-semibold underline underline-offset-4"
                        onClick={startEndgame}
                    >
                        Start endgame
                    </button>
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
                    <div className="flex items-center gap-1">
                        <Segmented
                            label="Part of the game"
                            value={view}
                            options={VIEWS}
                            onChange={setView}
                            className="min-w-0 flex-1"
                        />
                        <button
                            type="button"
                            aria-label="Rules"
                            className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() =>
                                openRulebook(
                                    view === "endgame" ? "endgame" : "hiding",
                                )
                            }
                        >
                            <BookOpen aria-hidden className="size-5" />
                        </button>
                    </div>
                    <RunningThermometers />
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
                            {viewing && <ShowMyZone />}
                            <EndgameChoice
                                state={state}
                                basis={basisSentence(list, state, radius, unit)}
                                zone={near}
                            />
                            {!near && (
                                <p className="text-[13px] text-muted-foreground">
                                    It starts and stops by itself as seekers
                                    with a shared location enter and leave your
                                    zone. Start it yourself if you know they are
                                    there.
                                </p>
                            )}
                            <SpotSection state={state} />
                            {inRoom && <RoomNotes />}
                        </>
                    )}
                </>
            )}
        </div>
    );
}

export default HiderPanel;
