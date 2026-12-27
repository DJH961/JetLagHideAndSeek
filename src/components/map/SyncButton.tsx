import { useStore } from "@nanostores/react";
import { CloudOff, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

import { room, roomStatus, syncNow } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

/** Syncs come every 3 to 10 seconds, so up to here all is well. */
const LIVE_MS = 15_000;

const age = (ms: number) =>
    ms < 60_000
        ? `${Math.floor(ms / 1000)} s`
        : `${Math.floor(ms / 60_000)} min`;

/** On the map while in a room: how current it is; a tap syncs at once. */
export const SyncButton = () => {
    const $room = useStore(room);
    const { state, lastSyncAt } = useStore(roomStatus);
    const [busy, setBusy] = useState(false);
    const [now, setNow] = useState(Date.now);

    useEffect(() => {
        if (!$room) return;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [!$room]);

    if (!$room || state === "gone") return null;

    const since = lastSyncAt ? Math.max(0, now - lastSyncAt) : null;
    const live = state !== "offline" && since !== null && since < LIVE_MS;
    const text = live ? "Live" : since === null ? "Sync" : age(since);
    const Icon = state === "offline" && !busy ? CloudOff : RefreshCw;

    const sync = async () => {
        setBusy(true);
        // Long enough to see that something happened
        await Promise.all([
            syncNow(),
            new Promise((resolve) => setTimeout(resolve, 500)),
        ]);
        setNow(Date.now());
        setBusy(false);
    };

    return (
        <button
            type="button"
            aria-label={`Sync the room now. ${live ? "Live" : since === null ? "Not synced yet" : `Last synced ${text} ago`}`}
            disabled={busy}
            onClick={() => void sync()}
            className={cn(
                "leaflet-full-screen-specific-name flex size-11 cursor-pointer flex-col items-center justify-center rounded-md border border-input bg-card text-foreground shadow-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                !live && "font-semibold text-destructive",
            )}
        >
            <Icon
                aria-hidden
                className={cn(
                    "size-4",
                    busy && "animate-spin motion-reduce:animate-none",
                )}
            />
            <span className="text-[11px] leading-tight tabular-nums">
                {text}
            </span>
        </button>
    );
};
