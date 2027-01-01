/** The hider's station and spot, and the pages to change them by hand. */
import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import {
    ClipboardPaste,
    Crosshair,
    LocateFixed,
    Lock,
    LockOpen,
    MapPin,
    TrainFront,
    TriangleAlert,
} from "@/components/icons";
import { formatCoordinates } from "@/components/LatLngPicker";
import { OwnBadges } from "@/components/stations/StopLines";
import { Pair, Row, Rows, Sign, SIGN_BUTTON } from "@/components/tabs/parts";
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
import { hidingRadiusUnits } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { noGps } from "@/lib/gps";
import { hider, runningEndgame } from "@/lib/hider";
import {
    followAgain,
    followGps,
    HAND_MAY_BE_NOTED,
    handMayBeNoted,
    isFixed,
    lockSpot,
    setSpot,
    spotFromGps,
    spotMode,
    spotState,
    stopFollowing,
    trustGps,
    unlockSpot,
    watchesGps,
    zoneState,
} from "@/lib/hiderController";
import { back, openPage } from "@/lib/panelPages";
import { parseCoordinates } from "@/lib/parseCoordinates";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { zoneRadius } from "@/lib/zoneRadius";

import { AskToMove, MoveCard, MoveStatus } from "./AskToMove";
import { PlaceMark } from "./PlaceMark";
import { useSpotRow } from "./spotRow";
import { choosing, spotWanted, stopChoosing } from "./stationChoice";
import { changeStation, StationSection } from "./StationSection";
import { actionClass, inputClass, primaryClass } from "./styles";
import {
    cancelPick,
    pickOnMap,
    tapSpot,
    useStationList,
} from "./useStationList";

/** The spot is where GPS sees the hider now. */
const useGpsNow = () => {
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [asking, setAsking] = useState(false);
    const go = async () => {
        setAsking(false);
        setBusy(true);
        setProblem(await spotFromGps());
        setBusy(false);
    };
    const start = () =>
        runningEndgame(hider.get()) ? setAsking(true) : void go();
    const confirm = (
        <AlertDialog open={asking} onOpenChange={setAsking}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Move your spot here?</AlertDialogTitle>
                    <AlertDialogDescription>
                        It is the endgame: answers count from this spot, and you
                        stay there.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel className="h-11">
                        Cancel
                    </AlertDialogCancel>
                    <AlertDialogAction
                        className="h-11"
                        onClick={() => void go()}
                    >
                        Move it
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
    return { problem, busy, start, confirm };
};

const small =
    "whitespace-nowrap max-[359px]:gap-1 max-[359px]:px-1.5 max-[359px]:text-[13px]";

/** The way which holds the spot now, of those side by side. */
const chosenClass = cn(actionClass, "border-2 border-ring bg-accent");

/** Where that is one of two ways; else it has its own row below. */
const PasteButton = () => (
    <button
        type="button"
        className={cn(actionClass, small)}
        onClick={() => openPage("hider", "spot")}
    >
        <ClipboardPaste className="size-4" aria-hidden />
        Paste
    </button>
);

const Spot = () => {
    const { spot, gpsWrong } = useStore(hider);
    const state = useStore(spotState);
    const watching = useStore(watchesGps);
    const wanted = useStore(spotWanted);
    const row = useSpotRow();
    const gps = useGpsNow();
    const { mode } = row;
    /** Another one needs the seekers. */
    const fixed = isFixed(state);
    /** The last step of choosing a station. */
    const missing =
        mode !== "endgame" &&
        wanted !== null &&
        !(spot && spot.updatedAt >= wanted);
    const Icon = gps.problem ? TriangleAlert : row.icon;
    const main = !spot || row.asks === "gps";
    const without = useStore(noGps);
    const follows = mode === "follows" && !!spot;
    const follow = () => {
        if (follows) return stopFollowing();
        followAgain();
        gps.start();
    };
    const locked = mode === "lock";

    return (
        <>
            <div
                className={cn(
                    "-m-1.5 flex min-h-[60px] items-center gap-2 px-2 py-1.5",
                    row.asks && "bg-accent",
                )}
            >
                <span className="flex size-10 shrink-0 items-center justify-center">
                    <PlaceMark of="spot" className="size-8" />
                </span>
                <div className="min-w-0 flex-1 leading-tight">
                    <h3 className="text-[15px] font-semibold">
                        {missing && !spot
                            ? "Where exactly are you?"
                            : "Your spot"}
                    </h3>
                    <p
                        role="status"
                        className="flex items-center gap-1 text-[13px] tabular-nums text-muted-foreground"
                    >
                        {Icon && (
                            <Icon className="size-3.5 shrink-0" aria-hidden />
                        )}
                        <span className="min-w-0 break-words">
                            {gps.problem ?? row.text}
                        </span>
                    </p>
                </div>
                {fixed ? (
                    <AskToMove what="spot" state={state} />
                ) : (
                    spot &&
                    mode !== "endgame" && (
                        <button
                            type="button"
                            className={cn(
                                row.asks === "lock" || row.asks === "unlock"
                                    ? primaryClass
                                    : actionClass,
                                "shrink-0",
                            )}
                            onClick={locked ? unlockSpot : lockSpot}
                        >
                            {locked ? (
                                <LockOpen className="size-4" aria-hidden />
                            ) : (
                                <Lock className="size-4" aria-hidden />
                            )}
                            {locked ? "Unlock" : "Lock"}
                        </button>
                    )
                )}
            </div>
            {!locked && (
                <div className="-mx-1.5 -mb-1.5 mt-1.5 flex flex-col gap-1.5 border-t px-2 py-1.5">
                    {!fixed && (
                        <Pair>
                            {!without && (
                                <button
                                    type="button"
                                    aria-pressed={
                                        mode === "endgame" ? undefined : follows
                                    }
                                    className={cn(
                                        follows
                                            ? chosenClass
                                            : main || row.asks === "follow"
                                              ? primaryClass
                                              : actionClass,
                                        small,
                                    )}
                                    disabled={gps.busy}
                                    onClick={
                                        mode === "endgame" ? gps.start : follow
                                    }
                                >
                                    <LocateFixed
                                        className="size-4"
                                        aria-hidden
                                    />
                                    {gps.busy
                                        ? "Finding…"
                                        : mode === "endgame"
                                          ? "Use GPS now"
                                          : "Follow GPS"}
                                </button>
                            )}
                            <button
                                type="button"
                                aria-pressed={
                                    mode === "endgame"
                                        ? undefined
                                        : mode === "hand" && !!spot
                                }
                                className={cn(
                                    without && !spot
                                        ? primaryClass
                                        : mode === "hand" && spot
                                          ? chosenClass
                                          : actionClass,
                                    small,
                                )}
                                onClick={tapSpot}
                            >
                                <MapPin className="size-4" aria-hidden />
                                Set on map
                            </button>
                            {without && <PasteButton />}
                        </Pair>
                    )}
                    {mode === "endgame" && (
                        <div className="flex flex-col gap-1.5 px-1">
                            <MoveStatus
                                state={state}
                                locked="Stay here until the endgame is over."
                            />
                            {without ? null : watching && !gpsWrong ? (
                                <p className="text-[13px] text-muted-foreground">
                                    GPS warns you when you leave it, while the
                                    app is open.
                                </p>
                            ) : (
                                <button
                                    type="button"
                                    className={actionClass}
                                    onClick={warnMe}
                                >
                                    <Crosshair className="size-4" aria-hidden />
                                    Warn me with GPS when I leave it
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}
            {gps.confirm}
        </>
    );
};

/** In the endgame, where GPS does not move the spot. */
const warnMe = () => {
    followGps.set(true);
    trustGps();
};

export const MyPlace = () => {
    const state = useStore(hider);
    const inRoom = !!useStore(room);
    const zone = useStore(zoneState);
    const spot = useStore(spotState);
    const mode = useStore(spotMode);
    const without = useStore(noGps);
    const radius = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    const { choice, changing } = useStore(choosing);
    const { stations } = useStationList();
    // Leaving the page keeps the station which counts
    useEffect(() => stopChoosing, []);
    const { station } = state;
    const locked = isFixed(zone);
    if (!station || ((choice || changing) && !locked)) {
        return <StationSection state={state} inRoom={inRoom} />;
    }
    const paste = !isFixed(spot) && mode !== "lock" && !without;
    const around = `${formatDistance({ value: radius, unit })} around it`;
    return (
        <>
            <Sign
                disc={
                    <span className="flex size-11 shrink-0 items-center justify-center">
                        <PlaceMark of="station" className="size-8" />
                    </span>
                }
                title={station.name || "Unnamed stop"}
                sub={
                    station.detail
                        ? `${station.detail}, ${around}`
                        : `Your zone, ${around}`
                }
                right={locked && <OwnBadges id={station.id} />}
                action={
                    !locked && (
                        <button
                            type="button"
                            className={SIGN_BUTTON}
                            onClick={() => changeStation(station, stations)}
                        >
                            Change
                        </button>
                    )
                }
            >
                <Spot />
            </Sign>
            {zone !== "locked" && zone !== "free" && (
                <div className="px-4">
                    <MoveStatus state={zone} locked="" />
                </div>
            )}
            {(paste || locked) && (
                <Rows>
                    {paste && (
                        <Row
                            icon={ClipboardPaste}
                            strong
                            title="Paste my spot"
                            onClick={() => openPage("hider", "spot")}
                        />
                    )}
                    {locked && (
                        <Row
                            icon={TrainFront}
                            strong
                            title="Change my station"
                            onClick={() => openPage("hider", "change")}
                        />
                    )}
                </Rows>
            )}
        </>
    );
};

export const SpotByHand = () => {
    const { spot } = useStore(hider);
    const mayBeNoted = useStore(handMayBeNoted);
    const [problem, setProblem] = useState<string | null>(null);
    const [typing, setTyping] = useState(false);
    const [text, setText] = useState("");
    useEffect(() => cancelPick, []);
    const set = (lat: number, lng: number) => {
        if (setSpot(lat, lng)) back("hider");
    };
    const apply = (pasted: string) => {
        const found = parseCoordinates(pasted);
        if (found) return set(found.lat, found.lng);
        setTyping(true);
        setProblem(
            "No coordinates found. Paste something like 49.61, 6.13 or a map link.",
        );
    };
    /** From the clipboard, or typed where reading that is not possible. */
    const paste = async () => {
        try {
            apply(await navigator.clipboard.readText());
        } catch {
            setTyping(true);
            setProblem("Could not read the clipboard. Paste into the field.");
        }
    };
    return (
        <>
            <Rows>
                <Row
                    icon={MapPin}
                    strong
                    title="Tap it on the map"
                    onClick={() => pickOnMap("Tap where you are", set)}
                />
                <Row
                    icon={ClipboardPaste}
                    strong
                    title="Paste coordinates"
                    onClick={paste}
                />
            </Rows>
            {mayBeNoted && (
                <p className="px-4 text-[13px] text-muted-foreground">
                    {HAND_MAY_BE_NOTED}
                </p>
            )}
            {problem && (
                <p role="alert" className="px-4 text-[13px] text-destructive">
                    {problem}
                </p>
            )}
            {typing && (
                <form
                    className="mx-2 flex gap-1"
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (text.trim()) apply(text);
                    }}
                >
                    <input
                        className={inputClass}
                        placeholder="49.61, 6.13 or map link"
                        aria-label="Coordinates or map link"
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                    />
                    <button type="submit" className={actionClass}>
                        Set
                    </button>
                </form>
            )}
            {spot && (
                <p className="px-4 text-[13px] tabular-nums">
                    Now at {formatCoordinates(spot.lat, spot.lng)}
                </p>
            )}
            <p className="px-4 text-[13px] text-muted-foreground">
                In the endgame answers count from your spot. GPS does not move
                it until you tap &ldquo;Follow GPS&rdquo;. Only this phone knows
                it.
            </p>
        </>
    );
};

export const ChangeStation = () => {
    const { station } = useStore(hider);
    const zone = useStore(zoneState);
    if (!station) return null;
    return (
        <>
            <div className="px-4">
                <MoveStatus
                    state={zone}
                    locked="Your zone is fixed since the seekers started."
                />
            </div>
            <Rows>
                <AskToMove what="zone" state={zone} />
                <MoveCard />
            </Rows>
        </>
    );
};
