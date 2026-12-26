import { useStore } from "@nanostores/react";
import { LogOut, RefreshCw, Users } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { hider } from "@/lib/hider";
import { roomName } from "@/lib/share/incoming";
import { createRoomLink } from "@/lib/share/links";
import {
    leaveRoom,
    room,
    roomStatus,
    startRoom,
    syncNow,
} from "@/lib/share/roomSession";

import { inputClass, Note, Problem, Section } from "./parts";
import { ROOM_STATES } from "./RoomBadge";
import { LinkResult } from "./ShareMyMap";

const ago = (time: number, now: number) => {
    const minutes = Math.floor((now - time) / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    return `${Math.floor(minutes / 60)} h ago`;
};

const Members = () => {
    const $room = useStore(room)!;
    const $status = useStore(roomStatus);
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 15_000);
        return () => clearInterval(timer);
    }, []);
    const state = ROOM_STATES[$status.state];
    const offset = $room.state.clockOffset ?? 0;

    return (
        <>
            <p role="status" className="flex items-center gap-2 text-[15px]">
                <state.icon aria-hidden className="size-4 shrink-0" />
                {state.long}
            </p>
            <Note>
                {$status.lastSyncAt
                    ? `Last synced ${ago($status.lastSyncAt, Math.max(now, $status.lastSyncAt))}.`
                    : "Not synced yet."}
            </Note>
            {$status.clients.length > 0 && (
                <ul className="flex flex-col gap-1 text-[15px]">
                    {$status.clients.map((client) => (
                        <li
                            key={client.clientId}
                            className="flex justify-between gap-3"
                        >
                            <span className="min-w-0 break-words">
                                {client.name || "Unnamed"}
                                {client.clientId === $room.clientId && " (you)"}
                            </span>
                            <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                                {ago(client.seenAt - offset, now)}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </>
    );
};

export const RoomSection = () => {
    const $room = useStore(room);
    const $status = useStore(roomStatus);
    const $hider = useStore(hider);
    const [name, setName] = useState(roomName.get());
    const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
    const warning = $hider.enabled && (
        <Problem>
            Rooms are for seekers. Everything in a room is visible to everyone
            in it. Your hiding station and spot are never shared.
        </Problem>
    );

    if ($room) {
        const gone = $status.state === "gone";
        return (
            <Section title="Live room">
                {warning}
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

    return (
        <Section title="Live room">
            <form
                className="flex flex-col gap-3"
                onSubmit={async (event) => {
                    event.preventDefault();
                    setState("busy");
                    roomName.set(name.trim());
                    try {
                        await startRoom(name.trim());
                        setState("idle");
                    } catch {
                        setState("failed");
                    }
                }}
            >
                <Note>
                    Seekers see each other&apos;s changes as they happen. A room
                    is deleted 30 days after its last change.
                </Note>
                {warning}
                <label className="flex flex-col gap-1 text-[13px]">
                    Your name
                    <input
                        required
                        maxLength={40}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className={inputClass}
                    />
                </label>
                <Button
                    type="submit"
                    variant="outline"
                    className="h-11"
                    disabled={!name.trim() || state === "busy"}
                >
                    <Users aria-hidden />
                    {state === "busy" ? "Starting…" : "Start a live room"}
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
