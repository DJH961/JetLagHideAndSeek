import { useStore } from "@nanostores/react";
import {
    LogOut,
    MapPin,
    MapPinOff,
    RefreshCw,
    TriangleAlert,
    Users,
} from "lucide-react";
import { useEffect, useId, useState } from "react";

import { KeepScreenOn } from "@/components/KeepScreenOn";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Segmented } from "@/components/ui/segmented";
import { questions } from "@/lib/context";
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
import { ROOM_STATES } from "./RoomBadge";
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
    const [role, setRole] = useState<Role>(() =>
        hider.get().enabled ? "hider" : "seeker",
    );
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
        apply: () => {
            const before = hider.get().enabled;
            roomName.set(name.trim());
            setHiderEnabled(role === "hider");
            if (role === "seeker") {
                if (share) turnOnLocation();
                else shareLocation.set(false);
            }
            return () => setHiderEnabled(before);
        },
    };
};

export const RoomFields = ({
    choice,
}: {
    choice: ReturnType<typeof useRoomChoice>;
}) => {
    const hint = useId();
    return (
        <>
            <label className="flex flex-col gap-1 text-[13px]">
                Your name
                <input
                    required
                    maxLength={40}
                    value={choice.name}
                    onChange={(e) => choice.setName(e.target.value)}
                    className={inputClass}
                />
            </label>
            <div className="flex items-center gap-3">
                <span aria-hidden className="text-[15px]">
                    I am:
                </span>
                <Segmented<Role>
                    label="I am"
                    value={choice.role}
                    onChange={choice.setRole}
                    options={[
                        { value: "seeker", label: "Seeker" },
                        { value: "hider", label: "Hider" },
                    ]}
                    className="flex-1 [&>button]:h-11"
                />
            </div>
            {choice.role === "seeker" && (
                <label className="flex min-h-11 items-start gap-3 py-1">
                    <Checkbox
                        className="mt-0.5 size-5"
                        aria-describedby={hint}
                        checked={choice.share}
                        onCheckedChange={(v) => choice.setShare(v === true)}
                    />
                    <span className="flex flex-col text-[15px]">
                        Share my live location
                        <span
                            id={hint}
                            className="text-[13px] text-muted-foreground"
                        >
                            Teammates see where you are, and hiders get the
                            endgame warning.
                        </span>
                    </span>
                </label>
            )}
        </>
    );
};

const MY_LOCATION = {
    off: "Not sharing your location",
    waiting: "Waiting for GPS",
    sharing: "Sharing",
    blocked: "Blocked: allow location for this site in your browser settings",
    failed: "No GPS signal",
};

/** For me as a seeker: what my location does, and the switch for it. */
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
        <div className="flex flex-col gap-2">
            <p role="status" className="flex items-center gap-2 text-[15px]">
                <Icon aria-hidden className="size-4 shrink-0" />
                {MY_LOCATION[shown]}
            </p>
            {(off || shown === "blocked") && (
                <>
                    <Note>
                        {shown === "blocked"
                            ? "Tap the icon beside the address, allow Location, then tap Turn on."
                            : "Teammates see where you are, and hiders get the endgame warning."}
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
            {$share && (
                <Button
                    type="button"
                    variant="ghost"
                    className="h-11 self-start"
                    onClick={() => shareLocation.set(false)}
                >
                    Stop sharing
                </Button>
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
            {player.role === "seeker" && (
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
            )}
        </li>
    );
};

const Members = () => {
    const $room = useStore(room)!;
    const $status = useStore(roomStatus);
    const $players = useStore(players);
    const $hider = useStore(hider);
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 15_000);
        return () => clearInterval(timer);
    }, []);
    const state = ROOM_STATES[$status.state];
    const serverNow =
        Math.max(now, $status.lastSyncAt ?? 0) + ($room.state.clockOffset ?? 0);
    const seekers = $players.filter((p) => p.role === "seeker");
    const hiders = $players.filter((p) => p.role === "hider");
    const sharing = seekers.filter((p) => p.location).length;

    return (
        <>
            <div className="flex flex-col gap-1">
                <p
                    role="status"
                    className="flex items-center gap-2 text-[15px]"
                >
                    <state.icon aria-hidden className="size-4 shrink-0" />
                    {state.long}
                </p>
                <Note>
                    {$status.lastSyncAt
                        ? `Last synced ${ago($status.lastSyncAt, Math.max(now, $status.lastSyncAt))}.`
                        : "Not synced yet."}
                </Note>
            </div>
            {!$hider.enabled && <MyLocation />}
            <div>
                <h3 className="text-[15px] font-semibold">Seekers</h3>
                {seekers.length > 0 ? (
                    <>
                        <Note>
                            {sharing} of {seekers.length} share their location
                        </Note>
                        <Rows>
                            {seekers.map((p) => (
                                <PlayerRow
                                    key={p.clientId}
                                    player={p}
                                    now={serverNow}
                                />
                            ))}
                        </Rows>
                    </>
                ) : (
                    <Note>No seekers yet.</Note>
                )}
            </div>
            <div>
                <h3 className="text-[15px] font-semibold">Hiders</h3>
                {hiders.length > 0 ? (
                    <Rows>
                        {hiders.map((p) => (
                            <PlayerRow
                                key={p.clientId}
                                player={p}
                                now={serverNow}
                            />
                        ))}
                    </Rows>
                ) : (
                    <Note>No hiders yet.</Note>
                )}
                <Note>Hiders never share their location.</Note>
            </div>
            <KeepScreenOn />
            <Note>
                Keep the app open on your phone: location and updates stop when
                it is closed. Change role with the Seeker/Hider switch at the
                top of the map.
            </Note>
        </>
    );
};

export const RoomSection = () => {
    const $room = useStore(room);
    const $status = useStore(roomStatus);
    const $questions = useStore(questions);
    const choice = useRoomChoice();
    const [state, setState] = useState<"idle" | "busy" | "failed">("idle");

    if ($room) {
        const gone = $status.state === "gone";
        return (
            <Section title="Live room">
                <Members />
                <div className="grid grid-cols-2 gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        className="h-11"
                        disabled={gone || $status.state === "syncing"}
                        onClick={() => void syncNow()}
                    >
                        <RefreshCw aria-hidden />
                        Sync now
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        className="h-11"
                        onClick={leaveRoom}
                    >
                        <LogOut aria-hidden />
                        Leave room
                    </Button>
                </div>
                <Note>Leaving keeps the map as it is now.</Note>
                {!gone && (
                    <LinkResult
                        url={createRoomLink($room.id, $room.key)}
                        status="Others join with this link."
                    />
                )}
            </Section>
        );
    }

    const unanswered = $questions.filter(
        (q) => (q.data as { answered?: boolean }).answered === false,
    ).length;

    return (
        <Section title="Live room">
            <form
                className="flex flex-col gap-3"
                onSubmit={async (event) => {
                    event.preventDefault();
                    setState("busy");
                    const undo = choice.apply();
                    try {
                        await startRoom(choice.name.trim());
                        setState("idle");
                    } catch {
                        undo();
                        setState("failed");
                    }
                }}
            >
                <Note>
                    Play together: changes appear as they happen. A room is
                    deleted 30 days after its last change.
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
                    variant="outline"
                    className="h-11"
                    disabled={!choice.name.trim() || state === "busy"}
                >
                    <Users aria-hidden />
                    {state === "busy"
                        ? "Starting…"
                        : choice.shares
                          ? "Start and share location"
                          : "Start a live room"}
                </Button>
                {state === "failed" && (
                    <Problem>
                        Could not start the room. Check your connection and try
                        again.
                    </Problem>
                )}
            </form>
        </Section>
    );
};
