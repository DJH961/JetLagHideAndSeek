import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import { CloudOff, RefreshCw } from "@/components/icons";
import { room, roomStatus, syncNow } from "@/lib/share/roomSession";

import { MapButton } from "./MapButton";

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
        <MapButton
            icon={state === "offline" && !busy ? CloudOff : RefreshCw}
            label={`Sync the room now. ${live ? "Live" : since === null ? "Not synced yet" : `Last synced ${text} ago`}`}
            text={text}
            spin={busy}
            disabled={busy}
            onClick={() => void sync()}
            className={live ? undefined : "text-destructive"}
        />
    );
};
