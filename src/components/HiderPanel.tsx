import { useStore } from "@nanostores/react";
import {
    BookOpen,
    ClipboardPaste,
    Crosshair,
    MapPin,
    MapPinOff,
    Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { TEXT_BUTTON } from "@/components/cards/shared";
import {
    hidingRadiusUnits,
    mapGeoJSON,
    questionFinishedMapData,
    questions,
} from "@/lib/context";
import { asks, houseRules, replies } from "@/lib/game/ledger";
import { mapCuts } from "@/lib/game/trips";
import {
    hider,
    type HiderState,
    hidesLocation,
    locationHidden,
    runningEndgame,
} from "@/lib/hider";
import {
    awayFromSpot,
    basisSentence,
    ensureHiderController,
    followGps,
    gpsError,
    isFixed,
    isOffMap,
    isSentCurrent,
    isZoneEliminated,
    metresOutsideZone,
    removeHidingPlace,
    rulingOutQuestions,
    setSpot,
    spotQuestions,
    spotState,
    startEndgame,
    stopEndgame,
    watchesGps,
    zoneState,
} from "@/lib/hiderController";
import { parseCoordinates } from "@/lib/parseCoordinates";
import { isHiderEndgame, showMyZone, stationSearch } from "@/lib/searchStation";
import { clockTick, endgame, serverNow } from "@/lib/share/endgame";
import { LOCATION_FRESH_MS, players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { zoneRadius } from "@/lib/zoneRadius";
import { automaticBasis, hasFixedBasis } from "@/maps/hiderAnswer";

import { distanceText, timeText } from "./EndgameBanner";
import { AnswerTimer } from "./game/AnswerTimer";
import { CardsLine } from "./game/CardReminder";
import { HoldControls } from "./game/HoldControls";
import { RunningThermometers } from "./game/RunningThermometers";
import { AskToMove, MoveStatus, PlayMove } from "./hider/AskToMove";
import { SeekerDistances } from "./hider/SeekerDistances";
import { choosing, spotWanted, stopChoosing } from "./hider/stationChoice";
import { StationSection } from "./hider/StationSection";
import {
    actionClass,
    boxClass,
    checkClass,
    inputClass,
    primaryClass,
} from "./hider/styles";
import { currentPosition, pickOnMap } from "./hider/useStationList";
import { Warning } from "./hider/Warning";
import { KeepScreenOn } from "./KeepScreenOn";
import { openRulebook } from "./rulebook/Rulebook";
import { ShowMyZone } from "./stations/ShowMyZone";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "./ui/alert-dialog";
import { Segmented } from "./ui/segmented";

ensureHiderController();

const ago = (time: number) => {
    const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
    if (seconds < 60) return "just now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
    return `${Math.floor(seconds / 3600)} h ago`;
};

/** Three in a row, the text wrapping where it must. */
const spotButton = cn(actionClass, "flex-auto gap-1.5 px-2 text-[13px]");

function SpotSection({
    state,
    withCard = false,
}: {
    state: HiderState;
    /** Also offer the Move card, where the station does not. */
    withCard?: boolean;
}) {
    const lock = useStore(spotState);
    const fixed = isFixed(lock);
    const watching = useStore(watchesGps);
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
            const { station } = hider.get();
            const here = await currentPosition();
            // The place may have been removed while GPS was searching
            if (!station || hider.get().station) setSpot(here.lat, here.lng);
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
        !fixed &&
        !!state.station &&
        wanted !== null &&
        !(spot && spot.updatedAt >= wanted);
    const expanded = !fixed && (asking || open);

    return (
        <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                    <h3 className="text-[15px] font-semibold">
                        {asking ? "Where exactly are you?" : "Your spot"}
                    </h3>
                    <p className="break-words text-[13px] tabular-nums text-muted-foreground">
                        {spot
                            ? fixed
                                ? "Fixed for the endgame."
                                : `Updated ${ago(spot.updatedAt)}${follow ? ", following GPS" : ""}`
                            : "Not set yet."}
                        {expanded &&
                            spot &&
                            `: ${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}`}
                    </p>
                </div>
                {fixed && <AskToMove what="spot" state={lock} />}
                {!asking && !fixed && (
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
            <MoveStatus
                state={lock}
                locked="Stay here until the endgame is over."
            />
            {fixed && withCard && <PlayMove />}
            {fixed &&
                (watching ? (
                    <p className="text-[13px]">
                        GPS warns you when you leave it, while the app is open.
                    </p>
                ) : (
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => {
                            gpsError.set(null);
                            followGps.set(true);
                        }}
                    >
                        <Crosshair className="size-4 shrink-0" aria-hidden />
                        Warn me with GPS when I leave it
                    </button>
                ))}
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

/** Back to nothing chosen, until the zone is fixed. */
function RemovePlace({ state }: { state: HiderState }) {
    const free = useStore(zoneState) === "free";
    if (!free || !(state.station || state.spot)) return null;
    return (
        <AlertDialog>
            <AlertDialogTrigger className={actionClass}>
                <Trash2 className="size-4" aria-hidden />
                Remove hiding place
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        Remove your hiding place?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        Station, zone and spot go. You can choose another any
                        time.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel className="h-11">Keep</AlertDialogCancel>
                    <AlertDialogAction
                        className="h-11"
                        onClick={() => {
                            stopChoosing();
                            removeHidingPlace();
                        }}
                    >
                        Remove
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

/** In place of all that tells where the hider is. */
function HiddenPlace() {
    return (
        <section className="flex flex-col gap-2">
            <h3 className="text-[15px] font-semibold">
                Your location is hidden
            </h3>
            <p className="text-[13px]">
                Your station, zone, spot, distances, endgame and unsent answers
                are not shown anywhere, so you can share a screenshot. Answers
                and the endgame go on as before.
            </p>
            <button
                type="button"
                className={primaryClass}
                onClick={() => locationHidden.set(false)}
            >
                <MapPin className="size-4" aria-hidden />
                Show my location
            </button>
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
    const hidden = useStore(hidesLocation);
    const list = useStore(questions);
    const cuts = useStore(mapCuts);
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
            ? rulingOutQuestions(state.station, cuts, radius, unit)
            : [];

    const away = useStore(awayFromSpot);
    /** An old spot, or one from another zone, is not fixed until confirmed. */
    const zone = useStore(zoneState);
    const unconfirmed =
        // Nothing is fixed outside of a game
        zone !== "free" &&
        !!runningEndgame(state) &&
        !!state.spot &&
        !state.spotFixed &&
        outside === 0;

    const wanted = useStore(spotWanted);
    const near = isHiderEndgame(state, list, radius, unit, seekers.length);
    // Also after choosing the station, until the spot is set or put off
    const { near: tapped, choice, changing } = useStore(choosing);
    const settingUp =
        !state.station ||
        // GPS updating the spot must not close a choice in the middle
        !!tapped ||
        !!choice ||
        changing ||
        (wanted !== null && !(state.spot && state.spot.updatedAt >= wanted));
    /** What is needed now; the hider may look at the rest any time. */
    // An endgame which comes and goes must not move the hider around
    const due: View = settingUp ? "place" : "play";
    const [view, setView] = useState<View>(due);
    useEffect(() => {
        setView(due);
    }, [due]);
    useEffect(() => {
        if (tapped || choice) setView("place");
    }, [tapped, choice]);

    const warnings = (
        <>
            {away > 0 && (
                <Warning>
                    You are {distanceText(away)} from your spot. Go back, or ask
                    to change it.
                </Warning>
            )}
            {unconfirmed && (
                <Warning>
                    Your spot was set {ago(state.spot!.updatedAt)}. Are you
                    still there? It is fixed then.{" "}
                    <button
                        type="button"
                        className="min-h-11 font-semibold underline underline-offset-4"
                        onClick={() =>
                            setSpot(state.spot!.lat, state.spot!.lng)
                        }
                    >
                        Yes
                    </button>{" "}
                    <button
                        type="button"
                        className="ml-3 min-h-11 font-semibold underline underline-offset-4"
                        onClick={() => setView("endgame")}
                    >
                        No, update it
                    </button>
                </Warning>
            )}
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
            ) : hidden ? (
                <>
                    <HiddenPlace />
                    <RunningThermometers />
                    <ToAnswer />
                    <CardsLine />
                    <HoldControls />
                </>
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
                    {inRoom && <SeekerDistances />}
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
                            <RemovePlace state={state} />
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
                            <SpotSection state={state} withCard />
                            {inRoom && <RoomNotes />}
                        </>
                    )}
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => locationHidden.set(true)}
                    >
                        <MapPinOff className="size-4" aria-hidden />
                        Hide my location for a screenshot
                    </button>
                </>
            )}
        </div>
    );
}

export default HiderPanel;
