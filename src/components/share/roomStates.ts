import { CircleAlert, CloudOff, Radio, RefreshCw } from "@/components/icons";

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
    gone: { icon: CircleAlert, short: "Expired", long: "Room expired" },
};
