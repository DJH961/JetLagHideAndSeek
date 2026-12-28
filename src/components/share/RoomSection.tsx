import { useStore } from "@nanostores/react";
import { LogOut, RefreshCw, Users } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Resets } from "@/components/flow/Resets";
import { CheckAnswers } from "@/components/game/CheckAnswers";
import { GamePanel } from "@/components/game/GamePanel";
import { NotificationSettings } from "@/components/game/NotificationSettings";
import { KeepScreenOn } from "@/components/KeepScreenOn";
import { NewRoundButton } from "@/components/NewRound";
import { PrepareAreaButton } from "@/components/PrepareAreaButton";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Segmented } from "@/components/ui/segmented";
import { panel, panelSize } from "@/lib/appearance";
import { followMe, questions } from "@/lib/context";
import { checkable } from "@/lib/game/check";
import { savedResult } from "@/lib/game/clock";
import {
    gameClock,
    gameNow,
    replies,
    requests,
    results,
    solo,
    writeRecords,
} from "@/lib/game/ledger";
import { agreeRequest } from "@/lib/game/requests";
import { hider } from "@/lib/hider";
import { setHiderEnabled } from "@/lib/hiderController";
import { comparedMap } from "@/lib/share/compareSession";
import { continueAlone } from "@/lib/share/continueAlone";
import { players, type Role, shareLocation } from "@/lib/share/gameRoom";
import { roomName } from "@/lib/share/incoming";
import {
    leaveRoom,
    room,
    roomStatus,
    startRoom,
    syncNow,
} from "@/lib/share/roomSession";
import { turnOnLocation } from "@/lib/share/seekerLocation";
import { forgetOtherAreas, tidyUp } from "@/lib/tidy";
import { cn } from "@/lib/utils";

import { Folds } from "./Folds";
import { MapSharing } from "./MapSharing";
import { inputClass, Note, Problem } from "./parts";
import { Players } from "./Players";
import { ROOM_STATES } from "./roomStates";
import { type RoomTab, Waiting } from "./Waiting";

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

const TABS: { value: RoomTab; label: string }[] = [
    { value: "game", label: "Game" },
    { value: "players", label: "Players" },
    { value: "more", label: "More" },
];

const LeaveButton = ({ className }: { className?: string }) => (
    <Button
        type="button"
        variant="outline"
        className={cn("h-11", className)}
        onClick={leaveRoom}
    >
        <LogOut aria-hidden />
        Leave room
    </Button>
);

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

type Part = "check" | "share" | "area" | "help";

const More = ({
    gone,
    part,
    onPart,
}: {
    gone: boolean;
    part: Part | null;
    onPart: (part: Part | null) => void;
}) => {
    const saved = savedResult(useStore(gameClock), useStore(results));
    const checks = checkable(useStore(questions), useStore(replies)).length > 0;
    const opener = (id: Part, label: string) => (
        <Opener
            label={label}
            open={part === id}
            onClick={() => onPart(part === id ? null : id)}
        />
    );
    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-col">
                <NotificationSettings compact />
                <KeepScreenOn />
            </div>
            <div className="grid grid-cols-3 gap-2">
                {checks && opener("check", "Check answers")}
                {opener("share", "Share map")}
                {opener("area", "Prepare area")}
                {opener("help", "Help")}
                {/* After a saved result the game part offers it */}
                {!gone && !saved && <NewRoundButton className={small} />}
                {!gone && <LeaveButton className={small} />}
            </div>
            <TechProblems gone={gone} />
            {!gone && <Resets />}
            {/* Stays mounted, so that a check is not lost */}
            <div hidden={part !== "check"}>
                <CheckAnswers />
            </div>
            {part === "share" && <MapSharing />}
            {part === "area" && <PrepareAreaButton />}
            {part === "help" && (
                <Note>
                    Keep the app open for updates. Leaving keeps the map. Change
                    role at the top of the map.
                </Note>
            )}
        </div>
    );
};

const InRoom = () => {
    const gone = useStore(roomStatus).state === "gone";
    const now = useServerNow();
    // Right after starting a room, inviting is what there is to do
    const [tab, setTab] = useState<RoomTab>(() =>
        !gameClock.get() && players.get().length <= 1 ? "players" : "game",
    );
    const comparing = !!useStore(comparedMap);
    const [part, setPart] = useState<Part | null>(comparing ? "share" : null);

    return (
        <>
            <Problems />
            <Waiting
                tab={tab}
                checking={tab === "more" && part === "check"}
                onOpen={(next) => {
                    setTab(next);
                    if (next === "more") setPart("check");
                }}
            />
            <Segmented
                label="Game"
                value={tab}
                options={TABS}
                onChange={setTab}
                className="p-0 [&>button]:h-11"
            />
            {/* All stay mounted, so that nothing typed or checked is lost */}
            <div hidden={tab !== "game"}>
                <GamePanel />
            </div>
            <div hidden={tab !== "players"}>
                <Players now={now} gone={gone} />
            </div>
            <div hidden={tab !== "more"}>
                <More gone={gone} part={part} onPart={setPart} />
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
                                Could not start the room. Check your connection
                                and try again.
                            </Problem>
                        )}
                        <Note>
                            Play together. A room is deleted 30 days after its
                            last change.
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
                </>
            )}
        </div>
    );
};
