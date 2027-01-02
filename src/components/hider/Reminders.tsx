/**
 * What a hider must not miss, one pop-up at a time on any tab: a station in
 * time, to be in the zone, and the spot in the endgame. `hidingReminders.ts`
 * says which one is due.
 */
import { useStore } from "@nanostores/react";
import { type ReactNode, useEffect, useState } from "react";

import { distanceText } from "@/components/EndgameBanner";
import { IconTile } from "@/components/game/Line";
import {
    ArrowLeft,
    Check,
    Footprints,
    LocateFixed,
    Lock,
    type LucideIcon,
    Map as MapIcon,
    MapPin,
    Search,
    TrainFront,
    TriangleAlert,
} from "@/components/icons";
import { Note, Sheet } from "@/components/share/parts";
import { Pair } from "@/components/tabs/parts";
import { agoText } from "@/components/tabs/seekerCellTexts";
import { hidingRadiusUnits } from "@/lib/context";
import { hideEndNow, putOffStation } from "@/lib/game/hideDeadline";
import {
    closeReminder,
    confirmInZone,
    loadNearby,
    nearbyStations,
    type NearStation,
    type Reminder,
    reminder,
    toMap,
} from "@/lib/game/hidingReminders";
import { second } from "@/lib/game/ledger";
import { formatClock } from "@/lib/game/model";
import { noGps } from "@/lib/gps";
import { hider, runningEndgame } from "@/lib/hider";
import {
    acceptSpot,
    awayWarning,
    correctSpot,
    findMe,
    HAND_MAY_BE_NOTED,
    handMayBeNoted,
    isFixed,
    metresOutsideZone,
    setSpot,
    spotAway,
    spotFromGps,
    whereSeen,
    zoneState,
} from "@/lib/hiderController";
import { mapPick } from "@/lib/mapOverlays";
import { showMyZone } from "@/lib/searchStation";
import { room } from "@/lib/share/roomSession";
import { zoneRadius } from "@/lib/zoneRadius";

import { GpsNote, GpsWrong } from "./GpsWrong";
import { PlaceMark } from "./PlaceMark";
import { choose, chooseStop, choosing, startChange } from "./stationChoice";
import { StationSection } from "./StationSection";
import { actionClass, primaryClass } from "./styles";
import { nearestStation, pickOnMap, stopsOf, tapSpot } from "./useStationList";
import { Warning } from "./Warning";

/** A tap on the map as it comes up must not close it unread. */
const UNREAD_MS = 800;

const Pop = ({
    icon: Icon,
    title,
    time,
    onDismiss,
    children,
}: {
    icon: LucideIcon;
    title: string;
    /** Milliseconds left, large. */
    time?: number;
    /** Escape and a tap beside it; without, only its buttons close it. */
    onDismiss?: () => void;
    children: ReactNode;
}) => {
    const [cameAt] = useState(Date.now);
    const picking = !!useStore(mapPick).pick;
    return (
        <Sheet
            label={title}
            away={picking}
            stays={!onDismiss}
            onDismiss={() => Date.now() - cameAt > UNREAD_MS && onDismiss?.()}
        >
            <div className="flex items-center gap-3">
                <IconTile Icon={Icon} />
                <h2 className="min-w-0 flex-1 font-show text-[17px] leading-tight">
                    {title}
                </h2>
            </div>
            {time !== undefined && (
                <p
                    role="timer"
                    className="-my-1 font-clock text-[38px] leading-tight"
                >
                    {formatClock(time)}
                </p>
            )}
            {children}
        </Sheet>
    );
};

const Text = ({ children }: { children: ReactNode }) => (
    <p className="text-[15px] leading-snug">{children}</p>
);

const Button = ({
    icon: Icon,
    main,
    disabled,
    onClick,
    children,
}: {
    icon?: LucideIcon;
    main?: boolean;
    disabled?: boolean;
    onClick: () => void;
    children: ReactNode;
}) => (
    <button
        type="button"
        className={main ? primaryClass : actionClass}
        disabled={disabled}
        onClick={onClick}
    >
        {Icon && <Icon className="size-4 shrink-0" aria-hidden />}
        {children}
    </button>
);

/** With one tap, or on to the exact stop where there are several. */
const hideHere = ({ place, name }: NearStation) => {
    const me = whereSeen.get();
    choose({
        name,
        stops: stopsOf(place),
        nearest: me ? nearestStation([place], me)?.id : undefined,
    });
};

/** The nearest stations with a button each. */
const Nearest = () => {
    const { stations, state } = useStore(nearbyStations);
    const without = useStore(noGps);
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const look = async () => {
        setBusy(true);
        setProblem(await findMe());
        setBusy(false);
    };
    if (stations.length) {
        return (
            <ul className="divide-y border-y">
                {stations.map((near, i) => (
                    <li
                        key={near.place.properties.id}
                        className="flex min-h-[52px] items-center gap-3 py-1"
                    >
                        <PlaceMark of="station" />
                        <span className="min-w-0 flex-1 leading-tight">
                            <span className="block break-words text-[15px] font-semibold">
                                {near.name}
                            </span>
                            <span className="block text-[13px] tabular-nums text-muted-foreground">
                                {distanceText(near.metres)} away
                            </span>
                        </span>
                        <Button main={i === 0} onClick={() => hideHere(near)}>
                            Hide here
                        </Button>
                    </li>
                ))}
            </ul>
        );
    }
    if (state === "loading") return <Text>Loading stations…</Text>;
    if (state === "failed") {
        return (
            <>
                <Text>Could not load the stations.</Text>
                <Pair>
                    <Button onClick={loadNearby}>Try again</Button>
                    <TapAnywhere />
                </Pair>
            </>
        );
    }
    if (without) return <TapAnywhere main />;
    return (
        <>
            {problem && <Warning>{problem}</Warning>}
            <Button main icon={LocateFixed} disabled={busy} onClick={look}>
                {busy ? "Finding…" : "Nearest to me"}
            </Button>
        </>
    );
};

/** Without a list of stations, or for one which is not in it. */
const TapAnywhere = ({ main }: { main?: boolean }) => (
    <Button
        main={main}
        icon={MapPin}
        onClick={() =>
            pickOnMap("Tap your station", (lat, lng) =>
                chooseStop({ id: "custom", name: "Chosen point", lat, lng }),
            )
        }
    >
        Tap my station
    </Button>
);

/** All ways to a station, as in the Hideout. */
const OtherStation = ({ onBack }: { onBack?: () => void }) => {
    const state = useStore(hider);
    const inRoom = !!useStore(room);
    const failed = useStore(nearbyStations).state === "failed";
    return (
        <>
            <div className="-mx-4 !basis-[calc(100%+2rem)]">
                <StationSection state={state} inRoom={inRoom} />
            </div>
            {failed && <TapAnywhere />}
            {onBack && (
                <Button icon={ArrowLeft} onClick={onBack}>
                    Back
                </Button>
            )}
        </>
    );
};

const PickStation = ({
    stage,
    left,
}: Extract<Reminder, { kind: "station" }>) => {
    const [other, setOther] = useState(false);
    const { choice, near } = useStore(choosing);
    const must = stage === "must";
    const elsewhere = other || !!choice || !!near;
    return (
        <Pop
            icon={TrainFront}
            title={must ? "Pick your station now" : "Pick your station"}
            time={left}
            onDismiss={must ? undefined : putOffStation}
        >
            {elsewhere ? (
                <OtherStation
                    onBack={choice ? undefined : () => setOther(false)}
                />
            ) : (
                <>
                    <Nearest />
                    <Pair>
                        {!must && (
                            <Button onClick={putOffStation}>Later</Button>
                        )}
                        <Button icon={Search} onClick={() => setOther(true)}>
                            Other station
                        </Button>
                    </Pair>
                </>
            )}
        </Pop>
    );
};

const IntoZone = (shown: Extract<Reminder, { kind: "zone" }>) => {
    const { choice, near, changing } = useStore(choosing);
    const fixed = isFixed(useStore(zoneState));
    // Only the time goes on while it is open
    const left = Math.max(0, useStore(hideEndNow)?.left ?? 0);
    const { spot } = useStore(hider);
    const outside = shown.state === "outside";
    const close = () => closeReminder("zone");
    const other = !fixed && (
        <Button icon={TrainFront} onClick={() => startChange("")}>
            Other station
        </Button>
    );
    return (
        <Pop
            icon={Footprints}
            title={
                outside
                    ? "Get into your zone"
                    : shown.state === "spot"
                      ? "Set your spot"
                      : "Are you in your zone?"
            }
            time={left}
            onDismiss={close}
        >
            {!fixed && (changing || choice || near) ? (
                <OtherStation />
            ) : shown.state === "spot" ? (
                <>
                    <Text>
                        {spot
                            ? "Your spot is outside your zone. It has to be inside when the hiding time ends."
                            : "Say where you hide before the hiding time ends."}
                    </Text>
                    <Pair>
                        <Button onClick={close}>Later</Button>
                        <Button main icon={MapPin} onClick={tapSpot}>
                            Set on map
                        </Button>
                    </Pair>
                </>
            ) : outside ? (
                <>
                    <Text>
                        You are <b>{distanceText(shown.metres)}</b> outside. You
                        have to be inside when the hiding time ends.
                    </Text>
                    <Pair>
                        {other}
                        <Button main onClick={close}>
                            OK
                        </Button>
                    </Pair>
                </>
            ) : (
                <>
                    <Text>
                        GPS cannot see where you are. You have to be inside when
                        the hiding time ends.
                    </Text>
                    <Pair>
                        {other}
                        <Button main icon={Check} onClick={confirmInZone}>
                            I am in my zone
                        </Button>
                    </Pair>
                </>
            )}
        </Pop>
    );
};

const LeftZone = ({ metres }: { metres: number }) => {
    const warning = useStore(awayWarning);
    useStore(second);
    const close = () => closeReminder("left-zone");
    const told = !!warning?.sentAt;
    return (
        <Pop
            icon={TriangleAlert}
            title="You are outside your zone"
            time={
                warning && !told
                    ? Math.max(0, warning.dueAt - Date.now())
                    : undefined
            }
            onDismiss={close}
        >
            <Text>
                Go back in, <b>{distanceText(metres)}</b>.
                {told
                    ? " The seekers were told."
                    : warning && " When this runs out, the seekers are told."}
            </Text>
            <GpsNote />
            <Pair>
                <GpsWrong />
                <Button
                    main
                    icon={MapIcon}
                    onClick={() => {
                        close();
                        showMyZone();
                        toMap();
                    }}
                >
                    Show on map
                </Button>
            </Pair>
        </Pop>
    );
};

const LeftSpot = ({ metres }: { metres: number }) => {
    const told = !!useStore(awayWarning)?.sentAt;
    const close = () => closeReminder("left-spot");
    return (
        <Pop
            icon={TriangleAlert}
            title="You are leaving your spot"
            onDismiss={close}
        >
            <Text>
                You are <b>{distanceText(metres)}</b> from it. In the endgame
                you have to stay. Go back.
                {told && " The seekers were told."}
            </Text>
            <GpsNote />
            <Pair>
                <GpsWrong />
                <Button main onClick={close}>
                    I go back
                </Button>
            </Pair>
        </Pop>
    );
};

const Locked = () => {
    const byHand = runningEndgame(useStore(hider))?.by === "hand";
    const without = useStore(noGps);
    return (
        <Pop
            icon={Lock}
            title="Endgame. Your spot is locked"
            onDismiss={acceptSpot}
        >
            <Text>
                {!byHand && "The seekers are in your zone. "}Stay at your spot
                until they find you.
                {!without && " You get a warning if you move away."}
            </Text>
            <Pair>
                <Button onClick={correctSpot}>Correct it</Button>
                <Button main icon={Check} onClick={acceptSpot}>
                    This is my spot
                </Button>
            </Pair>
        </Pop>
    );
};

/** The endgame could not lock the spot by itself, or locked a wrong one. */
const WhereAreYou = ({
    why,
}: Pick<Extract<Reminder, { kind: "spot-doubt" }>, "why">) => {
    const state = useStore(hider);
    const { spot } = state;
    const away = useStore(spotAway);
    const mayBeNoted = useStore(handMayBeNoted);
    const without = useStore(noGps);
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    useStore(second);
    const outside = metresOutsideZone(
        state,
        useStore(zoneRadius),
        useStore(hidingRadiusUnits),
    );
    const close = () => closeReminder("spot-doubt");
    const age = spot && agoText(Date.now() - spot.updatedAt);
    const reason = {
        none: "Your spot is not set.",
        poor: "GPS is not exact enough here.",
        away: away
            ? `GPS sees you ${distanceText(away)} from your spot.`
            : "GPS sees you away from your spot.",
        old: `Your spot was set ${age}.`,
        outside: `Your spot is ${distanceText(outside)} outside your zone.`,
        correct: "Set the place where you stay.",
    }[why];
    return (
        <Pop
            icon={MapPin}
            title="Endgame. Where exactly are you?"
            onDismiss={close}
        >
            <Text>
                {reason} Answers now count from it, and you stay there. The
                seekers do not see it.
            </Text>
            {mayBeNoted && <Note>{HAND_MAY_BE_NOTED}</Note>}
            {problem && <Warning>{problem}</Warning>}
            <Pair>
                {!without && (
                    <Button
                        main
                        icon={LocateFixed}
                        disabled={busy}
                        onClick={async () => {
                            setBusy(true);
                            setProblem(await spotFromGps());
                            setBusy(false);
                        }}
                    >
                        {busy ? "Finding…" : "Use GPS now"}
                    </Button>
                )}
                <Button main={without} icon={MapPin} onClick={tapSpot}>
                    Set on map
                </Button>
            </Pair>
            <Pair className="-mt-2">
                {spot && !outside && (
                    <Button onClick={() => setSpot(spot.lat, spot.lng)}>
                        My spot is right
                    </Button>
                )}
                <Button onClick={close}>Later</Button>
            </Pair>
        </Pop>
    );
};

const OTHERS =
    "dialog[open]:not([data-reminder] dialog), [role=dialog][data-state=open], [role=alertdialog][data-state=open]";

/** Whether something else is open, which this must neither cover nor be under. */
const useOthers = () => {
    const [others, setOthers] = useState(true);
    useEffect(() => {
        const look = () => setOthers(!!document.querySelector(OTHERS));
        look();
        const observer = new MutationObserver(look);
        observer.observe(document.body, {
            subtree: true,
            attributeFilter: ["open", "data-state"],
        });
        // Those which go away as a whole change no attribute
        const timer = setInterval(look, 500);
        return () => {
            observer.disconnect();
            clearInterval(timer);
        };
    }, []);
    return others;
};

export const Reminders = () => {
    const due = useStore(reminder);
    return due && <OneAtATime due={due} />;
};

const OneAtATime = ({ due }: { due: Reminder }) => {
    // It waits for its turn, and gives way
    const others = useOthers();
    return (
        <div data-reminder className="contents">
            {!others && <Shown due={due} />}
        </div>
    );
};

const Shown = ({ due }: { due: Reminder }) => {
    switch (due.kind) {
        case "station":
            return <PickStation {...due} />;
        case "zone":
            return <IntoZone {...due} />;
        case "left-zone":
            return <LeftZone metres={due.metres} />;
        case "left-spot":
            return <LeftSpot metres={due.metres} />;
        case "spot-locked":
            return <Locked />;
        case "spot-doubt":
            return <WhereAreYou why={due.why} />;
    }
};
