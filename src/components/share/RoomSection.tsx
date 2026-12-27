import { useStore } from "@nanostores/react";
import {
    ChevronDown,
    LogOut,
    MapPin,
    MapPinOff,
    RefreshCw,
    TriangleAlert,
    Users,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { CheckAnswers } from "@/components/game/CheckAnswers";
import { GamePanel } from "@/components/game/GamePanel";
import { NotificationSettings } from "@/components/game/NotificationSettings";
import { boxClass } from "@/components/hider/styles";
import { KeepScreenOn } from "@/components/KeepScreenOn";
import { NewRoundButton } from "@/components/NewRound";
import { PrepareAreaButton } from "@/components/PrepareAreaButton";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { panel, panelSize } from "@/lib/appearance";
import { followMe, questions } from "@/lib/context";
import { savedResult } from "@/lib/game/clock";
import { gameClock, results } from "@/lib/game/ledger";
import { hider } from "@/lib/hider";
import { setHiderEnabled } from "@/lib/hiderController";
import {
    LOCATION_FRESH_MS,
    locationState,
    type Player,
    players,
    type Role,
    shareLocation,
} from "@/lib/share/gameRoom";
import { roomName } from "@/lib/share/incoming";
import { createRoomLink } from "@/lib/share/links";
import {
    leaveRoom,
    room,
    roomStatus,
    startRoom,
    syncNow,
} from "@/lib/share/roomSession";
import { turnOnLocation } from "@/lib/share/seekerLocation";

import { inputClass, Note, Problem, Rows, Section } from "./parts";
import { ROOM_STATES } from "./roomStates";
import { LinkResult } from "./ShareMyMap";

const ago = (time: number, now: number) => {
    const minutes = Math.floor((now - time) / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    return `${Math.floor(minutes / 60)} h ago`;
};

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
                className="h-16 flex-col gap-0"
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
    <label className="flex flex-col gap-1 text-[13px]">
        Your name
        <input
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
                    Teammates see where you are, and hiders get the endgame
                    warning.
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

const MY_LOCATION = {
    off: "Not sharing your location",
    waiting: "Waiting for GPS",
    sharing: "Sharing",
    blocked: "Blocked: allow location for this site in your browser settings",
    failed: "No GPS signal",
};

/** In my own row as a seeker: what my location does, and its switch. */
const MyLocation = () => {
    const $share = useStore(shareLocation);
    const { state } = useStore(locationState);
    const off = !$share || state === "off";
    const shown = off ? "off" : state;
    const Icon = off
        ? MapPinOff
        : state === "blocked" || state === "failed"
          ? TriangleAlert
          : MapPin;
    return (
        <div className="flex flex-col gap-1">
            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 text-[13px]">
                    <Icon aria-hidden className="size-3.5 shrink-0" />
                    <span role="status">{MY_LOCATION[shown]}</span>
                </span>
                <input
                    type="checkbox"
                    role="switch"
                    aria-label="Share my location"
                    className={boxClass}
                    checked={!off}
                    onChange={(e) =>
                        e.target.checked
                            ? turnOnLocation()
                            : shareLocation.set(false)
                    }
                />
            </label>
            {off && (
                <Note>
                    Teammates see where you are, and hiders get the endgame
                    warning.
                </Note>
            )}
            {shown === "blocked" && (
                <>
                    <Note>
                        Tap the icon beside the address, allow Location, then
                        tap Turn on.
                    </Note>
                    <Button
                        type="button"
                        className="h-11"
                        onClick={turnOnLocation}
                    >
                        <MapPin aria-hidden />
                        Turn on
                    </Button>
                </>
            )}
        </div>
    );
};

const PlayerRow = ({ player, now }: { player: Player; now: number }) => {
    const { location } = player;
    const age = location ? now - location.at : 0;
    const Icon = location ? MapPin : MapPinOff;
    return (
        <li className="flex flex-col gap-0.5 py-2">
            <span className="flex justify-between gap-3 text-[15px]">
                <span className="min-w-0 break-words">
                    {player.name || "Unnamed"}
                    {player.isMe && " (you)"}
                </span>
                <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                    {ago(player.isMe ? now : player.seenAt, now)}
                </span>
            </span>
            {player.role === "seeker" &&
                (player.isMe ? (
                    <MyLocation />
                ) : (
                    <span
                        className={`flex items-center gap-1.5 text-[13px] tabular-nums ${location && age < LOCATION_FRESH_MS ? "text-foreground" : "text-muted-foreground"}`}
                    >
                        <Icon aria-hidden className="size-3.5 shrink-0" />
                        {!location
                            ? "No location"
                            : age < 60_000
                              ? "Location live"
                              : `Location ${Math.floor(age / 60_000)} min old`}
                    </span>
                ))}
        </li>
    );
};

/** Open while I'm alone, otherwise a row to open. */
const Invite = () => {
    const $room = useStore(room)!;
    const alone = useStore(players).length <= 1;
    const [chosen, setChosen] = useState<boolean | null>(null);
    const open = chosen ?? alone;
    return (
        <div className="flex flex-col gap-3 border-y border-border py-1">
            <button
                type="button"
                aria-expanded={open}
                className="flex min-h-11 items-center justify-between gap-2 text-left text-[15px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setChosen(!open)}
            >
                Invite players
                <ChevronDown
                    aria-hidden
                    className={`size-4 shrink-0 ${open ? "rotate-180" : ""}`}
                />
            </button>
            {open && <LinkResult url={createRoomLink($room.id, $room.key)} />}
        </div>
    );
};

const PlayerList = ({
    title,
    list,
    now,
}: {
    title: string;
    list: Player[];
    now: number;
}) =>
    list.length > 0 ? (
        <Rows>
            {list.map((p) => (
                <PlayerRow key={p.clientId} player={p} now={now} />
            ))}
        </Rows>
    ) : (
        <Note>No {title.toLowerCase()} yet.</Note>
    );

/** What is rarely needed, out of the way. */
const More = ({ gone }: { gone: boolean }) => {
    const saved = savedResult(useStore(gameClock), useStore(results));
    const [chosen, setChosen] = useState(false);
    // A room that is gone leaves only this to do
    const open = chosen || gone;
    return (
        <div className="flex flex-col gap-3">
            <button
                type="button"
                aria-expanded={open}
                className="flex min-h-11 items-center justify-between gap-2 text-left text-[15px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setChosen(!chosen)}
            >
                More
                <ChevronDown
                    aria-hidden
                    className={`size-4 shrink-0 ${open ? "rotate-180" : ""}`}
                />
            </button>
            {open && (
                <>
                    {/* After a saved result the game panel offers it */}
                    {!gone && !saved && <NewRoundButton />}
                    <PrepareAreaButton />
                    <KeepScreenOn />
                    <Note>
                        Keep the app open, or location and updates stop. Change
                        role at the top of the map.
                    </Note>
                    <Button
                        type="button"
                        variant="outline"
                        className="h-11"
                        onClick={leaveRoom}
                    >
                        <LogOut aria-hidden />
                        Leave room
                    </Button>
                    <Note>Leaving keeps the map as it is now.</Note>
                </>
            )}
        </div>
    );
};

const InRoom = () => {
    const $room = useStore(room)!;
    const $status = useStore(roomStatus);
    const $players = useStore(players);
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 15_000);
        return () => clearInterval(timer);
    }, []);
    const state = ROOM_STATES[$status.state];
    const gone = $status.state === "gone";
    const serverNow =
        Math.max(now, $status.lastSyncAt ?? 0) + ($room.state.clockOffset ?? 0);
    const seekers = $players.filter((p) => p.role === "seeker");
    const hiders = $players.filter((p) => p.role === "hider");
    const sharing = seekers.filter((p) => p.location).length;

    return (
        <>
            <div className="flex items-center justify-between gap-2">
                <p
                    role="status"
                    className="flex min-w-0 items-center gap-2 text-[15px]"
                >
                    <state.icon aria-hidden className="size-4 shrink-0" />
                    <span className="min-w-0">
                        {state.long}
                        {!gone &&
                            $status.lastSyncAt &&
                            `, synced ${ago($status.lastSyncAt, Math.max(now, $status.lastSyncAt))}`}
                    </span>
                </p>
                <Button
                    type="button"
                    variant="outline"
                    className="h-11 shrink-0"
                    disabled={gone || $status.state === "syncing"}
                    onClick={() => void syncNow()}
                >
                    <RefreshCw aria-hidden />
                    Sync
                </Button>
            </div>
            <div>
                <h3 className="text-[15px] font-semibold">Seekers</h3>
                {seekers.length > 0 && (
                    <Note>
                        {sharing} of {seekers.length} share their location
                    </Note>
                )}
                <PlayerList title="Seekers" list={seekers} now={serverNow} />
            </div>
            <div>
                <h3 className="text-[15px] font-semibold">Hiders</h3>
                <PlayerList title="Hiders" list={hiders} now={serverNow} />
                <Note>Hiders never share their location.</Note>
            </div>
            <NotificationSettings />
            {!gone && <Invite />}
            <CheckAnswers />
            <More gone={gone} />
        </>
    );
};

export const RoomSection = () => {
    const $room = useStore(room);
    const clock = useStore(gameClock);
    const $questions = useStore(questions);
    const choice = useRoomChoice();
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
        <div ref={top} className="flex flex-col gap-4">
            {/* Joining or starting a room comes first */}
            <div className={!$room && !clock ? "order-1" : undefined}>
                <Section title="Game">
                    <GamePanel />
                    {!$room && <CheckAnswers />}
                </Section>
            </div>
            <Section title="Live room">
                {$room ? (
                    <InRoom />
                ) : (
                    <form
                        className="flex flex-col gap-3"
                        onSubmit={(event) => {
                            event.preventDefault();
                            void start();
                        }}
                    >
                        <Note>
                            Play together: changes appear as they happen. A room
                            is deleted 30 days after its last change.
                        </Note>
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
                    </form>
                )}
            </Section>
        </div>
    );
};
