import { useStore } from "@nanostores/react";
import { LogOut, RefreshCw, Users } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { CheckAnswers } from "@/components/game/CheckAnswers";
import { EndRoundButton } from "@/components/game/EndRound";
import { GamePanel } from "@/components/game/GamePanel";
import { GameSetup } from "@/components/game/GameSetup";
import { NewRoundButton } from "@/components/NewRound";
import { PanelTabs } from "@/components/PanelTabs";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { panel, panelSize } from "@/lib/appearance";
import { followMe, questions } from "@/lib/context";
import { checkable } from "@/lib/game/check";
import { oldQuestions } from "@/lib/game/clearing";
import { savedResult } from "@/lib/game/clock";
import { raiseFlag } from "@/lib/game/flags";
import {
    gameClock,
    gameNow,
    replies,
    requests,
    results,
    solo,
    writeRecords,
} from "@/lib/game/ledger";
import { phaseOf } from "@/lib/game/model";
import { agreeRequest } from "@/lib/game/requests";
import { type GameTab, gameTab } from "@/lib/gameTab";
import { hider } from "@/lib/hider";
import { setHiderEnabled } from "@/lib/hiderController";
import { comparedMap } from "@/lib/share/compareSession";
import { continueAlone } from "@/lib/share/continueAlone";
import { clockTick } from "@/lib/share/endgame";
import { players, type Role, shareLocation } from "@/lib/share/gameRoom";
import { roomName } from "@/lib/share/incoming";
import {
    leaveRoom,
    room,
    roomStatus,
    startNewRound,
    startRoom,
    syncNow,
} from "@/lib/share/roomSession";
import { turnOnLocation } from "@/lib/share/seekerLocation";
import { forgetOtherAreas, tidyUp } from "@/lib/tidy";
import { cn } from "@/lib/utils";

import { Folds } from "./Folds";
import { MapSharing } from "./MapSharing";
import { inputClass, Note, Problem, Sheet } from "./parts";
import { Players } from "./Players";
import { ROOM_STATES } from "./roomStates";
import { Waiting } from "./Waiting";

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

const ROLES: [Role, string, string][] = [
    ["seeker", "Seeker", "I search"],
    ["hider", "Hider", "I hide"],
];

export const RoleButtons = ({
    role: chosen,
    onChoose,
}: {
    role: Role | null;
    onChoose: (role: Role) => void;
}) => (
    <div role="group" aria-label="I am" className="grid grid-cols-2 gap-2">
        {ROLES.map(([role, name, task]) => (
            <Button
                key={role}
                type="button"
                variant={chosen === role ? "default" : "outline"}
                aria-pressed={chosen === role}
                className="h-14 flex-col gap-0"
                onClick={() => onChoose(role)}
            >
                <span className="text-[17px] font-semibold">{name}</span>
                <span className="text-[13px]">{task}</span>
            </Button>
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

const RoomFields = ({
    choice,
}: {
    choice: ReturnType<typeof useRoomChoice>;
}) => (
    <>
        <NameField choice={choice} />
        <RoleButtons role={choice.role} onChoose={choice.setRole} />
        {choice.role === "seeker" && <LocationField choice={choice} />}
    </>
);

const TABS: { value: GameTab; label: string }[] = [
    { value: "game", label: "Game" },
    { value: "players", label: "Players" },
    { value: "setup", label: "Set-up" },
];

/** Without a room there is nobody to list. */
const ALONE = TABS.filter(({ value }) => value !== "players");

/** The part of the rules which fits the moment. */
const useRules = (tab: GameTab) => {
    const clock = useStore(gameClock);
    useStore(clockTick);
    if (tab !== "game" || !clock) return "round";
    if (clock.foundAt !== null) return "results";
    return phaseOf(clock, gameNow()) === "hiding" ? "hiding" : "asking";
};

/** Leaves at once, or first asks what happens to the questions. */
const LeaveButton = ({ className }: { className?: string }) => {
    const count = useStore(oldQuestions);
    const [asking, setAsking] = useState(false);
    const leave = (clear: boolean) => {
        setAsking(false);
        leaveRoom();
        // Without the room this is for this phone only
        if (clear) startNewRound();
    };
    return (
        <>
            <Button
                type="button"
                variant="outline"
                className={cn("h-11", className)}
                onClick={() => (count ? setAsking(true) : leave(false))}
            >
                <LogOut aria-hidden />
                Leave room
            </Button>
            {asking && (
                <Sheet label="Leave room" onDismiss={() => setAsking(false)}>
                    <h2 className="text-[17px] font-semibold">
                        Leave and clear the old questions?
                    </h2>
                    <p className="text-[15px]">
                        {count === 1
                            ? "1 question is"
                            : `${count} questions are`}{" "}
                        left on this phone. The room keeps them for the others.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            className={small}
                            onClick={() => leave(false)}
                        >
                            Leave, keep them
                        </Button>
                        <Button
                            type="button"
                            className={small}
                            onClick={() => leave(true)}
                        >
                            Leave and clear
                        </Button>
                    </div>
                    <Button
                        type="button"
                        variant="ghost"
                        className="h-11"
                        onClick={() => setAsking(false)}
                    >
                        Stay in the room
                    </Button>
                </Sheet>
            )}
        </>
    );
};

/** Nothing while all is well: the map's sync button shows that. */
const Problems = () => {
    const state = useStore(roomStatus).state;
    if (state !== "offline" && state !== "gone") return null;
    const { icon: Icon, long } = ROOM_STATES[state];
    if (state === "gone") {
        return (
            <div
                role="alert"
                className="flex items-center gap-2 rounded-md border-2 border-primary p-2"
            >
                <Icon aria-hidden className="size-5 shrink-0" />
                <p className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold">
                        {long}
                    </span>
                    <span className="block text-[13px] text-muted-foreground">
                        Leaving keeps the map.
                    </span>
                </p>
                <LeaveButton className="shrink-0" />
            </div>
        );
    }
    return (
        <div className="flex items-center gap-2">
            <Icon aria-hidden className="size-4 shrink-0" />
            <p role="status" className="min-w-0 flex-1 text-[13px]">
                {long}
            </p>
            <Button
                type="button"
                variant="ghost"
                aria-label="Sync"
                className="size-11 shrink-0"
                onClick={() => void syncNow()}
            >
                <RefreshCw aria-hidden />
            </Button>
        </div>
    );
};

/** The server's time, as far as this phone knows it. */
const useServerNow = () => {
    const offset = useStore(room)?.state.clockOffset ?? 0;
    const lastSyncAt = useStore(roomStatus).lastSyncAt ?? 0;
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 15_000);
        return () => clearInterval(timer);
    }, []);
    return Math.max(now, lastSyncAt) + offset;
};

const small = "h-auto min-h-11 gap-1 whitespace-normal px-1 text-[13px]";

/** A button of the grid which opens something below it. */
const Opener = ({
    label,
    open,
    onClick,
}: {
    label: string;
    open: boolean;
    onClick: () => void;
}) => (
    <Button
        type="button"
        variant="outline"
        aria-expanded={open}
        className={cn(small, open && "bg-accent font-semibold")}
        onClick={onClick}
    >
        {label}
    </Button>
);

/** For when one side's phones fail: play on without them, or without a room. */
const TechProblems = ({ gone }: { gone: boolean }) => {
    const side = useStore(hider).enabled ? "hiders" : "seekers";
    const others = side === "hiders" ? "seekers" : "hiders";
    const absent = useStore(solo);
    const [confirming, setConfirming] = useState(false);
    const playWithout = () => {
        writeRecords(
            {
                "q:solo": {
                    absent: others,
                    by: room.get()?.name ?? "",
                    at: Math.round(gameNow()),
                },
            },
            { soon: true },
        );
        raiseFlag("solo", {
            title: `Playing on without the ${others}`,
            detail: "Requests count as agreed",
        });
        // What waits for them counts as agreed now
        for (const r of requests.get()) {
            if (r.state === "open" && r.by === side) agreeRequest(r.id);
        }
        setConfirming(false);
    };
    const label = `${others === "hiders" ? "Hiders" : "Seekers"} can't use the app`;
    return (
        <div className="flex flex-col gap-1">
            {confirming ? (
                <>
                    <Note>
                        Play without the {others}? Requests then count as
                        agreed, and you enter{" "}
                        {others === "hiders" ? "answers" : "questions"} for
                        them.
                    </Note>
                    <div className="grid grid-cols-2 gap-2">
                        <Button
                            type="button"
                            className={small}
                            onClick={playWithout}
                        >
                            Play without them
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            className={small}
                            onClick={() => setConfirming(false)}
                        >
                            Cancel
                        </Button>
                    </div>
                </>
            ) : (
                <div className="grid grid-cols-2 gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        className={cn(small, gone && "col-span-2")}
                        onClick={continueAlone}
                    >
                        Continue on my own
                    </Button>
                    {!gone && (
                        <Button
                            type="button"
                            variant="outline"
                            className={small}
                            disabled={absent?.absent === others}
                            onClick={() => setConfirming(true)}
                        >
                            {label}
                        </Button>
                    )}
                </div>
            )}
            <Note>On your own, the game stays on this phone.</Note>
        </div>
    );
};

/** What belongs to playing: the clock, the check of the answers, what is next. */
const Playing = ({
    gone,
    checking,
    onCheck,
}: {
    gone: boolean;
    checking: boolean;
    onCheck: (open: boolean) => void;
}) => {
    const clock = useStore(gameClock);
    const saved = savedResult(clock, useStore(results));
    const checks = checkable(useStore(questions), useStore(replies)).length > 0;
    // After a saved result the game itself offers it
    const newRound = !gone && !!clock && !saved;
    return (
        <div className="flex flex-col gap-2">
            <GamePanel />
            {(checks || newRound) && (
                <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                    {checks && (
                        <Opener
                            label="Check answers"
                            open={checking}
                            onClick={() => onCheck(!checking)}
                        />
                    )}
                    {newRound &&
                        (clock.foundAt === null ? (
                            <EndRoundButton clock={clock} className={small} />
                        ) : (
                            <NewRoundButton className={small} />
                        ))}
                </div>
            )}
            {/* Stays mounted, so that a check is not lost */}
            <div hidden={!checking}>
                <CheckAnswers />
            </div>
        </div>
    );
};

/** Who plays, how others get in, and the ways out. */
const People = ({
    now,
    gone,
    sharing,
}: {
    now: number;
    gone: boolean;
    sharing: boolean;
}) => {
    const [part, setPart] = useState<"share" | "help" | null>(
        sharing ? "share" : null,
    );
    const toggle = (id: "share" | "help") => setPart(part === id ? null : id);
    return (
        <div className="flex flex-col gap-2">
            <Players now={now} gone={gone} />
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                <Opener
                    label="Share map"
                    open={part === "share"}
                    onClick={() => toggle("share")}
                />
                <Opener
                    label="Phone trouble"
                    open={part === "help"}
                    onClick={() => toggle("help")}
                />
                {!gone && <LeaveButton className={small} />}
            </div>
            {part === "share" && <MapSharing />}
            {part === "help" && <TechProblems gone={gone} />}
            {!gone && (
                <Note>
                    Leaving keeps the map. Change your role at the top of the
                    map.
                </Note>
            )}
        </div>
    );
};

const InRoom = () => {
    const gone = useStore(roomStatus).state === "gone";
    const now = useServerNow();
    const tab = useStore(gameTab);
    const comparing = !!useStore(comparedMap);
    const [checking, setChecking] = useState(false);
    // Right after starting a room, inviting is what there is to do
    useEffect(() => {
        if (gameTab.get() === "setup") return;
        const inviting = !gameClock.get() && players.get().length <= 1;
        gameTab.set(inviting || comparing ? "players" : "game");
    }, []);

    return (
        <>
            <Problems />
            <Waiting
                tab={tab}
                checking={tab === "game" && checking}
                onOpen={(to) => {
                    gameTab.set(to === "check" ? "game" : to);
                    if (to === "check") setChecking(true);
                }}
            />
            <PanelTabs
                label="Game"
                value={tab}
                options={TABS}
                onChange={gameTab.set}
                rules={useRules(tab)}
            />
            {/* All stay mounted, so that nothing typed or checked is lost */}
            <div hidden={tab !== "game"}>
                <Playing
                    gone={gone}
                    checking={checking}
                    onCheck={setChecking}
                />
            </div>
            <div hidden={tab !== "players"}>
                <People now={now} gone={gone} sharing={comparing} />
            </div>
            <div hidden={tab !== "setup"}>
                <GameSetup />
            </div>
        </>
    );
};

/** The clock without a room. */
const Game = () => (
    <div className="flex flex-col gap-3">
        <GamePanel />
        <CheckAnswers />
    </div>
);

export const RoomSection = () => {
    const $room = useStore(room);
    const clock = useStore(gameClock);
    const $questions = useStore(questions);
    const choice = useRoomChoice();
    const compared = !!useStore(comparedMap);
    const tab = useStore(gameTab);
    const alone = tab === "setup" ? "setup" : "game";
    const rules = useRules(alone);
    const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
    const top = useRef<HTMLDivElement>(null);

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
            setState("idle");
            if (choice.role === "hider") {
                panelSize.set("half");
                panel.set("hider");
            } else {
                requestAnimationFrame(() => top.current?.scrollIntoView());
            }
        } catch {
            undo();
            setState("failed");
        }
    };

    return (
        <div ref={top} className="flex flex-col gap-2">
            {$room ? (
                <InRoom />
            ) : (
                <>
                    <PanelTabs
                        label="Game"
                        value={alone}
                        options={ALONE}
                        onChange={gameTab.set}
                        rules={rules}
                    />
                    {alone === "setup" && <GameSetup />}
                    <div
                        className="flex flex-col gap-2"
                        hidden={alone === "setup"}
                    >
                        {/* A running clock comes before joining */}
                        {clock && <Game />}
                        <form
                            aria-label="Live room"
                            className="flex flex-col gap-2"
                            onSubmit={(event) => {
                                event.preventDefault();
                                void start();
                            }}
                        >
                            <RoomFields choice={choice} />
                            {choice.role === "hider" && unanswered > 0 && (
                                <Note>
                                    {unanswered === 1
                                        ? "Your 1 unanswered question becomes a draft"
                                        : `Your ${unanswered} unanswered questions become drafts`}{" "}
                                    only seekers can see.
                                </Note>
                            )}
                            <Button
                                type="submit"
                                className="h-11"
                                disabled={
                                    !choice.name.trim() ||
                                    !choice.role ||
                                    state === "busy"
                                }
                            >
                                <Users aria-hidden />
                                {state === "busy"
                                    ? "Starting…"
                                    : !choice.role
                                      ? "Choose seeker or hider"
                                      : choice.shares
                                        ? "Start and share location"
                                        : "Start a live room"}
                            </Button>
                            {state === "failed" && (
                                <Problem>
                                    Could not start the room. Check your
                                    connection and try again.
                                </Problem>
                            )}
                            <Note>
                                Play together. A room is deleted 30 days after
                                its last change.
                            </Note>
                        </form>
                        <Folds
                            defaultOpen={compared ? "share" : null}
                            items={[
                                !clock && {
                                    id: "clock",
                                    label: "Game clock",
                                    content: <Game />,
                                },
                                {
                                    id: "share",
                                    label: "Share or open a map",
                                    content: <MapSharing />,
                                },
                            ]}
                        />
                    </div>
                </>
            )}
        </div>
    );
};
