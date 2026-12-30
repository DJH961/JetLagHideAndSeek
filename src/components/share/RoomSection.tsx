/** The Game tab: the round first, then all else as cells and tiles. */
import { useStore } from "@nanostores/react";
import {
    BookOpen,
    CircleAlert,
    CircleDot,
    ClipboardCheck,
    ClipboardList,
    EyeOff,
    Flag,
    Layers,
    Link,
    LogOut,
    MapPin,
    RefreshCw,
    Search,
    Share2,
    Timer,
    TrainFront,
    Trophy,
    Users,
} from "lucide-react";
import { useEffect, useId, useState } from "react";

import { CurseRow } from "@/components/curses/Curses";
import { useSetupPages } from "@/components/flow/SetupPage";
import { CheckAnswers } from "@/components/game/CheckAnswers";
import { EndPage, LeaveSheet } from "@/components/game/EndPage";
import { GamePanel } from "@/components/game/GamePanel";
import { NeedsYouList } from "@/components/game/NeedsYouList";
import { Results, useBestText } from "@/components/game/Results";
import { RoundNotes, useNotesText } from "@/components/game/RoundNotes";
import { primaryClass } from "@/components/hider/styles";
import { openRulebook } from "@/components/rulebook/Rulebook";
import {
    Cell,
    CellTable,
    Facts,
    Heading,
    NeedsYou,
    Row,
    Rows,
    SwitchRow,
    Tile,
    Tiles,
} from "@/components/tabs/parts";
import { TabPages } from "@/components/tabs/TabPages";
import { Checkbox } from "@/components/ui/checkbox";
import { panel, panelSize } from "@/lib/appearance";
import {
    followMe,
    hidingRadius,
    hidingRadiusUnits,
    questions,
    trainStations,
} from "@/lib/context";
import { type Distance } from "@/lib/edition";
import {
    checkable,
    checkRequest,
    checkResult,
    isPending,
} from "@/lib/game/check";
import { distanceText } from "@/lib/game/flow";
import {
    gameClock,
    gameNow,
    houseRules,
    replies,
    sizeNow,
} from "@/lib/game/ledger";
import { phaseOf } from "@/lib/game/model";
import { needsYou } from "@/lib/game/needsYou";
import { answerMinutes } from "@/lib/game/rules";
import { hider } from "@/lib/hider";
import { setHiderEnabled } from "@/lib/hiderController";
import { openPage, pageOf, panelPages } from "@/lib/panelPages";
import { comparedMap } from "@/lib/share/compareSession";
import { clockTick } from "@/lib/share/endgame";
import { players, type Role, shareLocation } from "@/lib/share/gameRoom";
import { roomName } from "@/lib/share/incoming";
import { room, roomStatus, startRoom, syncNow } from "@/lib/share/roomSession";
import { turnOnLocation } from "@/lib/share/seekerLocation";
import { forgetOtherAreas, tidyUp } from "@/lib/tidy";
import { cn } from "@/lib/utils";

import { MapSharing } from "./MapSharing";
import { OpenLink } from "./OpenLink";
import { inputClass, Note, Problem } from "./parts";
import { PhoneTrouble, Players, usePlayersText } from "./Players";
import { ROOM_STATES } from "./roomStates";

/** Name, role and location choice for starting and joining. */
export const useRoomChoice = () => {
    const [name, setName] = useState(roomName.get);
    // Never preselected: a hider joining as seeker would see the drafts
    const [role, setRole] = useState<Role | null>(null);
    const [share, setShare] = useState(shareLocation.get);
    return {
        name,
        setName,
        role,
        setRole,
        share,
        setShare,
        shares: role === "seeker" && share,
        /** Call from the tap itself; returns how to take it back. */
        apply: (as = role) => {
            const before = hider.get().enabled;
            if (!as) return () => {};
            roomName.set(name.trim());
            setHiderEnabled(as === "hider");
            // Also counts for a hider who becomes a seeker in a later round
            if (!share) shareLocation.set(false);
            else if (as === "seeker") {
                turnOnLocation();
                // The others are on the map, so I should be as well
                followMe.set(true);
            }
            return () => setHiderEnabled(before);
        },
    };
};

const ROLES = [
    { role: "seeker", name: "Seeker", task: "I search", icon: Search },
    { role: "hider", name: "Hider", task: "I hide", icon: EyeOff },
] as const;

export const RoleButtons = ({
    role: chosen,
    onChoose,
}: {
    role: Role | null;
    onChoose: (role: Role) => void;
}) => (
    <div role="group" aria-label="I am" className="grid grid-cols-2 gap-1">
        {ROLES.map(({ role, name, task, icon: Icon }) => (
            <button
                key={role}
                type="button"
                aria-pressed={chosen === role}
                className={cn(
                    "flex min-h-[52px] min-w-0 items-center gap-3 rounded-md border px-3 py-1 text-left leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    chosen === role
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-card hover:bg-accent",
                )}
                onClick={() => onChoose(role)}
            >
                <Icon aria-hidden className="size-5 shrink-0" />
                <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">
                        {name}
                    </span>
                    <span className="block text-xs">{task}</span>
                </span>
            </button>
        ))}
    </div>
);

export const NameField = ({
    choice,
}: {
    choice: ReturnType<typeof useRoomChoice>;
}) => (
    <label className="flex">
        <span className="sr-only">Your name</span>
        <input
            placeholder="Your name"
            required
            maxLength={40}
            autoComplete="given-name"
            value={choice.name}
            onChange={(e) => choice.setName(e.target.value)}
            className={inputClass}
        />
    </label>
);

export const LocationField = ({
    choice,
    label = "Share my live location",
}: {
    choice: ReturnType<typeof useRoomChoice>;
    label?: string;
}) => {
    const hint = useId();
    return (
        <label className="flex min-h-11 items-start gap-3 py-1">
            <Checkbox
                className="mt-0.5 size-5"
                aria-describedby={hint}
                checked={choice.share}
                onCheckedChange={(v) => choice.setShare(v === true)}
            />
            <span className="flex flex-col text-[15px]">
                {label}
                <span id={hint} className="text-[13px] text-muted-foreground">
                    For teammates and the endgame warning.
                </span>
            </span>
        </label>
    );
};

/** Starts a live room, or joins one. */
const PlayTogether = () => {
    const choice = useRoomChoice();
    const $questions = useStore(questions);
    const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
    const unanswered = $questions.filter(
        (q) => (q.data as { answered?: boolean }).answered === false,
    ).length;

    const start = async () => {
        setState("busy");
        const undo = choice.apply();
        try {
            await startRoom(choice.name.trim());
            // Questions taken along keep their photos
            void (questions.get().length ? forgetOtherAreas() : tidyUp());
            if (choice.role === "hider") {
                panelSize.set("half");
                panel.set("hider");
            }
        } catch {
            undo();
            setState("failed");
        }
    };

    return (
        <>
            <form
                aria-label="Live room"
                className="flex flex-col gap-2"
                onSubmit={(event) => {
                    event.preventDefault();
                    void start();
                }}
            >
                <div className="mx-2 flex flex-col gap-1">
                    <NameField choice={choice} />
                    <RoleButtons role={choice.role} onChoose={choice.setRole} />
                </div>
                {choice.role === "seeker" && (
                    <Rows>
                        <SwitchRow
                            icon={MapPin}
                            title="Share my live location"
                            hint="For teammates and the endgame warning"
                            checked={choice.share}
                            onChange={choice.setShare}
                        />
                    </Rows>
                )}
                {choice.role === "hider" && unanswered > 0 && (
                    <div className="px-4">
                        <Note>
                            {unanswered === 1
                                ? "Your 1 unanswered question becomes a draft"
                                : `Your ${unanswered} unanswered questions become drafts`}{" "}
                            only seekers can see.
                        </Note>
                    </div>
                )}
                <button
                    type="submit"
                    className={cn(primaryClass, "mx-2")}
                    disabled={
                        !choice.name.trim() || !choice.role || state === "busy"
                    }
                >
                    <Users aria-hidden className="size-4" />
                    {state === "busy"
                        ? "Starting…"
                        : !choice.role
                          ? "Choose seeker or hider"
                          : choice.shares
                            ? "Start and share location"
                            : "Start a live room"}
                </button>
                {state === "failed" && (
                    <div className="px-4">
                        <Problem>
                            Could not start the room. Check your connection and
                            try again.
                        </Problem>
                    </div>
                )}
                <div className="px-4">
                    <Note>
                        A room is deleted 30 days after its last change.
                    </Note>
                </div>
            </form>
            <Rows>
                <Row
                    icon={Link}
                    title="Join with a link"
                    hint="Or scan the QR code of another player"
                    onClick={() => openPage("share", "join")}
                />
            </Rows>
        </>
    );
};

/** Nothing while all is well. */
const Problems = () => {
    const state = useStore(roomStatus).state;
    const [leaving, setLeaving] = useState(false);
    const { icon: Icon, long } = ROOM_STATES[state];
    if (state === "gone" || leaving) {
        return (
            <>
                <NeedsYou
                    icon={CircleAlert}
                    title={ROOM_STATES.gone.long}
                    text="Leaving keeps the map"
                    action={
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={() => setLeaving(true)}
                        >
                            <LogOut aria-hidden className="size-4" />
                            Leave
                        </button>
                    }
                />
                {leaving && <LeaveSheet onClose={() => setLeaving(false)} />}
            </>
        );
    }
    if (state !== "offline") return null;
    return (
        <Rows>
            <Row
                icon={Icon}
                title="Offline"
                hint={long.replace("Offline: changes", "Changes")}
                end={
                    <button
                        type="button"
                        aria-label="Sync"
                        className="flex size-11 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => void syncNow()}
                    >
                        <RefreshCw aria-hidden className="size-5" />
                    </button>
                }
            />
        </Rows>
    );
};

/** The part of the rules which fits the moment. */
const useRules = () => {
    const clock = useStore(gameClock);
    useStore(clockTick);
    if (!clock) return "round";
    if (clock.foundAt !== null) return "results";
    return phaseOf(clock, gameNow()) === "hiding" ? "hiding" : "asking";
};

const useCheckText = () => {
    const count = checkable(useStore(questions), useStore(replies)).length;
    const pending = isPending(useStore(checkRequest), useStore(checkResult));
    const { enabled } = useStore(hider);
    if (pending && count && !enabled) return "Hiders are asked";
    return count
        ? `${count} ${count === 1 ? "answer" : "answers"}`
        : "No answers yet";
};

const Overview = () => {
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const { check, corrected, blocked } = useStore(needsYou);
    const stations = useStore(trainStations).length;
    const size = useStore(sizeNow);
    const radius = distanceText({
        value: useStore(hidingRadius),
        unit: useStore(hidingRadiusUnits) as Distance["unit"],
    });
    const minutes = answerMinutes("radius", size, useStore(houseRules));
    const people = usePlayersText();
    const answers = useCheckText();
    const best = useBestText();
    const notes = useNotesText();
    const go = (page: string) => () => openPage("share", page);
    return (
        <CellTable>
            {inRoom ? (
                <Cell
                    icon={Users}
                    title="Players"
                    value={people}
                    count={+blocked}
                    onClick={go("players")}
                />
            ) : (
                clock && (
                    <Cell
                        icon={Users}
                        title="Play together"
                        value="Start or join a room"
                        onClick={go("room")}
                    />
                )
            )}
            <Cell
                icon={ClipboardCheck}
                title="Check answers"
                value={answers}
                count={+(check || corrected > 0)}
                onClick={go("check")}
            />
            <Cell
                icon={Trophy}
                title="Results"
                value={best}
                onClick={go("results")}
            />
            {(inRoom || clock) && (
                <Cell
                    icon={Flag}
                    title="Round notes"
                    value={notes}
                    onClick={go("notes")}
                />
            )}
            <Cell
                wide
                icon={ClipboardList}
                title="Set-up and house rules"
                onClick={go("setup")}
            >
                <Facts
                    items={[
                        {
                            icon: Layers,
                            text: size[0].toUpperCase() + size.slice(1),
                        },
                        { icon: CircleDot, text: radius },
                        ...(stations
                            ? [{ icon: TrainFront, text: `${stations}` }]
                            : []),
                        { icon: Timer, text: `${minutes} min` },
                    ]}
                />
            </Cell>
        </CellTable>
    );
};

const Main = () => {
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    return (
        <>
            {inRoom && <Problems />}
            <NeedsYouList />
            <CurseRow />
            <GamePanel />
            {!inRoom && !clock && (
                <>
                    <Heading>Play together</Heading>
                    <PlayTogether />
                    <Heading>On this phone</Heading>
                    <Rows>
                        <Row
                            icon={Timer}
                            title="Play without a room"
                            hint="The clock is under Set-up"
                            onClick={() => openPage("share", "setup")}
                        />
                    </Rows>
                </>
            )}
            <Overview />
            <Tiles cols={3}>
                <Tile
                    icon={BookOpen}
                    label="Rulebook"
                    onClick={() => openRulebook()}
                />
                <Tile
                    icon={Share2}
                    label="Share or save map"
                    onClick={() => openPage("share", "share")}
                />
                <Tile
                    icon={LogOut}
                    label="End or leave"
                    onClick={() => openPage("share", "end")}
                />
            </Tiles>
        </>
    );
};

/** Right after starting a room, inviting is what there is to do. */
const useFirstPage = () => {
    const inRoom = !!useStore(room);
    const compared = !!useStore(comparedMap);
    useEffect(() => {
        const at = pageOf("share");
        // Those two are gone with the room
        if (at && at !== "room" && at !== "join") return;
        const inviting =
            inRoom && !gameClock.get() && players.get().length <= 1;
        panelPages.set({
            ...panelPages.get(),
            share: compared ? ["share"] : inviting ? ["players"] : [],
        });
    }, [inRoom, compared]);
};

export const RoomSection = () => {
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const rules = useRules();
    const setup = useSetupPages();
    useFirstPage();
    return (
        <TabPages
            panel="share"
            root={{ rules, content: <Main /> }}
            pages={{
                players: inRoom && {
                    title: "Players",
                    rules: "round",
                    content: <Players />,
                },
                phone: inRoom && {
                    title: "Somebody’s phone does not work",
                    content: <PhoneTrouble />,
                },
                // Mounted from the start, so that a check is not lost
                check: {
                    title: "Check answers",
                    rules: "asking",
                    content: <CheckAnswers />,
                    keep: true,
                },
                results: {
                    title: "Results",
                    rules: "results",
                    content: <Results />,
                },
                notes: {
                    title: "Round notes",
                    rules: "deductions",
                    content: <RoundNotes />,
                },
                share: {
                    title: "Share or save map",
                    content: <MapSharing />,
                },
                end: { title: "End or leave", content: <EndPage /> },
                room: !inRoom &&
                    !!clock && {
                        title: "Play together",
                        rules: "round",
                        content: <PlayTogether />,
                    },
                join: !inRoom && {
                    title: "Join with a link",
                    content: (
                        <div className="mx-2 flex flex-col gap-1">
                            <OpenLink />
                        </div>
                    ),
                },
                ...setup,
            }}
        />
    );
};
