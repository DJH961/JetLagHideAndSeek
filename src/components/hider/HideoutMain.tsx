/** The first screen of the Hideout: what matters to a hider now. */
import { useStore } from "@nanostores/react";
import { type ReactNode, useMemo } from "react";

import {
    AwayNote,
    distanceText,
    endgameTask,
} from "@/components/EndgameBanner";
import { FoundButton } from "@/components/game/FoundButton";
import { RunningThermometers } from "@/components/game/RunningThermometers";
import {
    Crosshair,
    Flag,
    FlaskConical,
    House,
    LocateFixed,
    Lock,
    LockOpen,
    MapPin,
    MapPinOff,
    Search,
    TrainFront,
} from "@/components/icons";
import {
    Heading,
    NeedsYou,
    Pair,
    Sign,
    SIGN_BUTTON,
    Tile,
    Tiles,
} from "@/components/tabs/parts";
import { SeekerCells, useSeekerGroups } from "@/components/tabs/SeekerCells";
import { agoText } from "@/components/tabs/seekerCellTexts";
import {
    hidingRadiusUnits,
    mapGeoJSON,
    questionFinishedMapData,
    questions,
} from "@/lib/context";
import { hideEndNow } from "@/lib/game/hideDeadline";
import { gameClock, houseRules, replies } from "@/lib/game/ledger";
import { formatClock } from "@/lib/game/model";
import { noGps } from "@/lib/gps";
import { hider, locationHidden, runningEndgame } from "@/lib/hider";
import {
    awayFromSpot,
    awayFromZone,
    followAgain,
    HAND_NOTED,
    handIsNoted,
    isOffMap,
    isSentCurrent,
    isZoneEliminated,
    lockSpot,
    metresOutsideZone,
    rulingOutQuestions,
    setSpot,
    spotFromGps,
    spotHeld,
    spotQuestions,
    spotState,
    startEndgame,
    unlockSpot,
    zoneHeld,
    zoneState,
} from "@/lib/hiderController";
import { openPage } from "@/lib/panelPages";
import { clockTick } from "@/lib/share/endgame";
import { room } from "@/lib/share/roomSession";
import { zoneRadius } from "@/lib/zoneRadius";
import { automaticBasis, hasFixedBasis } from "@/maps/hiderAnswer";

import { MoveStatus } from "./AskToMove";
import { GpsNote, GpsWrong } from "./GpsWrong";
import { HiderCards } from "./HiderCards";
import { OpenAnswers } from "./OpenAnswers";
import { type SpotRow, useSpotRow } from "./spotRow";
import { findNearest, tapStation } from "./stationChoice";
import { actionClass, primaryClass } from "./styles";
import { tapSpot } from "./useStationList";
import { Warning } from "./Warning";

const toSpot = () => openPage("hider", "place");

/** "My place" says what is wrong. */
const takeGps = () =>
    void spotFromGps().then((problem) => {
        if (problem) toSpot();
    });

/** For blocks which bring no margin of their own. */
const Block = ({ children }: { children: ReactNode }) => (
    <div className="mx-2 flex shrink-0 flex-col gap-2 empty:hidden">
        {children}
    </div>
);

/** In place of all that tells where the hider is. */
const HiddenPlace = () => (
    <>
        <Heading big plain>
            Your location is hidden
        </Heading>
        <p className="px-4 text-[13px]">
            Your station, zone, spot, distances, endgame and unsent answers are
            not shown anywhere, so you can share a screenshot. Answers and the
            endgame go on as before.
        </p>
        <Block>
            <button
                type="button"
                className={primaryClass}
                onClick={() => locationHidden.set(false)}
            >
                <MapPin className="size-4" aria-hidden />
                Show my location
            </button>
        </Block>
    </>
);

export const HiddenMain = () => (
    <>
        <HiddenPlace />
        <OpenAnswers />
        <Block>
            <RunningThermometers />
        </Block>
        <HiderCards />
    </>
);

/** Whatever is wrong with the zone, the spot or the answers. */
const Warnings = () => {
    const state = useStore(hider);
    const list = useStore(questions);
    const radius = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    const mask = useStore(questionFinishedMapData);
    const gameArea = useStore(mapGeoJSON);
    const edge = useStore(houseRules).edge;
    const answered = useStore(replies);
    const away = useStore(awayFromSpot);
    const zoneAway = useStore(awayFromZone);
    const held = useStore(zoneHeld);
    const inRoom = !!useStore(room);
    const without = useStore(noGps);
    useStore(clockTick);
    const span = runningEndgame(state);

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
        !span &&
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
        (!!span || spotQuestions(list, state, radius, unit).length > 0);
    const culprits =
        eliminated && state.station
            ? rulingOutQuestions(state.station, list, radius, unit)
            : [];
    /** An old spot, or one from another zone, is not fixed until confirmed. */
    const unconfirmed =
        // Nothing is fixed outside of a game
        held && !!span && !!state.spot && !state.spotFixed && outside === 0;

    return (
        <>
            {away > 0 && (
                <Warning actions={<GpsWrong />}>
                    You are {distanceText(away)} from your spot. Go back
                    {inRoom && ", or ask to change it"}.
                    <AwayNote />
                    <GpsNote />
                </Warning>
            )}
            {zoneAway > 0 && (
                <Warning actions={<GpsWrong />}>
                    You are {distanceText(zoneAway)} outside your hiding zone.
                    Go back.
                    <AwayNote />
                    <GpsNote />
                </Warning>
            )}
            {unconfirmed && (
                <Warning
                    actions={
                        <>
                            <button
                                type="button"
                                className={primaryClass}
                                onClick={() =>
                                    setSpot(state.spot!.lat, state.spot!.lng)
                                }
                            >
                                Yes, still there
                            </button>
                            <button
                                type="button"
                                className={actionClass}
                                onClick={toSpot}
                            >
                                No, update it
                            </button>
                        </>
                    }
                >
                    Your spot was set{" "}
                    {agoText(Date.now() - state.spot!.updatedAt)}. Are you still
                    there? It stays there then.{" "}
                    {state.spot && handIsNoted(state.spot) && HAND_NOTED}
                </Warning>
            )}
            {outside > 0 && (
                <Warning>
                    Your spot is {distanceText(outside)} outside your hiding
                    zone.
                </Warning>
            )}
            {needsSpot && (
                <Warning
                    actions={
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={without ? tapSpot : takeGps}
                        >
                            {without ? "Set it on the map" : "Use my GPS"}
                        </button>
                    }
                >
                    Endgame needs your exact spot.
                </Warning>
            )}
            {isOffMap(state.spot, gameArea, edge) && (
                <Warning>
                    Your spot is outside the game area, where hiding is not
                    allowed.
                </Warning>
            )}
            {askedInside && (
                <Warning
                    actions={
                        <button
                            type="button"
                            className={actionClass}
                            onClick={startEndgame}
                        >
                            <Flag className="size-4" aria-hidden />
                            Start endgame
                        </button>
                    }
                >
                    Seekers asked from inside your zone. If they are there,
                    start the endgame first.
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
};

/** How the request for another place stands, while there is one. */
const Moving = () => {
    const zone = useStore(zoneState);
    const spot = useStore(spotState);
    const state = [zone, spot].find((x) => x !== "free" && x !== "locked");
    if (!state) return null;
    return (
        <NeedsYou
            icon={House}
            quiet={state !== "agreed"}
            title="Another hiding place"
            text={<MoveStatus state={state} locked="" />}
            action={
                <button
                    type="button"
                    className={state === "agreed" ? primaryClass : actionClass}
                    onClick={() => openPage("hider", "place")}
                >
                    {state === "agreed" ? "Choose" : "Open"}
                </button>
            }
        />
    );
};

/** Always there: the lock, unless something else has to be done first. */
const SpotButton = ({ row }: { row: SpotRow }) => {
    const set = !!useStore(hider).spot;
    const asks =
        row.asks ?? (row.mode === "lock" ? "unlock" : set ? "lock" : "gps");
    const [Icon, label, go] = {
        lock: [Lock, "Lock", lockSpot] as const,
        unlock: [LockOpen, "Unlock", unlockSpot] as const,
        follow: [Crosshair, "Follow GPS", followAgain] as const,
        gps: useStore(noGps)
            ? ([MapPin, "Set spot", tapSpot] as const)
            : ([LocateFixed, "Use GPS", takeGps] as const),
    }[asks];
    return (
        <button type="button" className={SIGN_BUTTON} onClick={() => void go()}>
            <Icon aria-hidden />
            {label}
        </button>
    );
};

const Place = () => {
    const state = useStore(hider);
    const seekers = useSeekerGroups();
    const span = runningEndgame(state);
    const clock = useStore(gameClock);
    const away = useStore(awayFromSpot);
    const fixed = useStore(spotHeld);
    const spot = useSpotRow();
    const cells = seekers && (
        <SeekerCells
            groups={seekers.groups}
            onOpen={() => openPage("hider", "seekers")}
        />
    );
    if (!state.station) return cells && <Block>{cells}</Block>;
    return (
        <Sign
            icon={House}
            title={state.station.name || "Unnamed stop"}
            subIcon={span ? Flag : spot.icon}
            sub={span ? endgameTask(state, away, fixed) : spot.text}
            action={
                span && clock && clock.foundAt == null ? (
                    <FoundButton className={SIGN_BUTTON} />
                ) : (
                    !span && <SpotButton row={spot} />
                )
            }
            onOpen={() => openPage("hider", "place")}
        >
            {cells}
        </Sign>
    );
};

/** The first thing for a hider, and pressing towards the end. */
const PickStation = () => {
    const end = useStore(hideEndNow);
    const without = useStore(noGps);
    return (
        <NeedsYou
            icon={TrainFront}
            title="Pick your station"
            text={
                end ? (
                    <span className="tabular-nums">
                        {end.left > 0
                            ? `Hiding time ends in ${formatClock(end.left)}`
                            : "The hiding time is over"}
                    </span>
                ) : (
                    "It gives you the answer to every question."
                )
            }
        >
            <Pair>
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => {
                        openPage("hider", "place");
                        if (without) tapStation();
                        else void findNearest();
                    }}
                >
                    {without ? (
                        <MapPin className="size-4" aria-hidden />
                    ) : (
                        <LocateFixed className="size-4" aria-hidden />
                    )}
                    {without ? "Tap it" : "Nearest to me"}
                </button>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => openPage("hider", "place")}
                >
                    <Search className="size-4" aria-hidden />
                    Choose
                </button>
            </Pair>
        </NeedsYou>
    );
};

export const HideoutMain = () => {
    const state = useStore(hider);
    return (
        <>
            <OpenAnswers />
            <Block>
                <RunningThermometers />
                <Warnings />
            </Block>
            <Moving />
            {!state.station && <PickStation />}
            <Place />
            <HiderCards />
            <Tiles>
                <Tile
                    icon={Flag}
                    label={runningEndgame(state) ? "Endgame on" : "Endgame"}
                    disabled={!state.station}
                    onClick={() => openPage("hider", "endgame")}
                />
                <Tile
                    icon={FlaskConical}
                    label="Try questions"
                    onClick={() => openPage("hider", "try")}
                />
                <Tile
                    icon={TrainFront}
                    label="Stations, lines"
                    onClick={() => openPage("stations")}
                />
                <Tile
                    icon={MapPinOff}
                    label="Hide location"
                    onClick={() => locationHidden.set(true)}
                />
            </Tiles>
        </>
    );
};
