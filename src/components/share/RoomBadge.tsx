import { useStore } from "@nanostores/react";
import { CircleAlert, CloudOff, Radio, RefreshCw } from "lucide-react";

import { panel } from "@/lib/appearance";
import { players } from "@/lib/share/gameRoom";
import { room, roomStatus } from "@/lib/share/roomSession";

const syncing = { icon: RefreshCw, short: "Syncing", long: "Syncing" };

export const ROOM_STATES = {
    off: syncing,
    syncing,
    live: { icon: Radio, short: "Live", long: "Live" },
    offline: {
        icon: CloudOff,
        short: "Offline",
        long: "Offline: changes are kept and sent later",
    },
    gone: { icon: CircleAlert, short: "Room expired", long: "Room expired" },
};

/** The state of the live room; nothing while not in one. */
export const RoomBadge = () => {
    const $room = useStore(room);
    const $status = useStore(roomStatus);
    const $players = useStore(players);
    if (!$room) return null;
    const { icon: Icon, short } = ROOM_STATES[$status.state];
    const count = $status.state === "gone" ? 0 : $players.length;
    const counted = `${count} ${count === 1 ? "player" : "players"}`;
    const text = $status.state === "live" && count > 0 ? counted : short;
    return (
        <button
            type="button"
            aria-label={`Live room: ${text}`}
            onClick={() => panel.set("share")}
            className="flex min-h-10 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-[13px] font-semibold text-card-foreground shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <Icon aria-hidden className="size-4" />
            <span className="tabular-nums">{text}</span>
        </button>
    );
};
