import { useEffect, useState } from "react";

import { room } from "@/lib/share/roomSession";

/** A server time as the time on this phone. */
export const clockTime = (at: number) =>
    new Date(at - (room.get()?.state.clockOffset ?? 0)).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
    });

export const useOnline = () => {
    const [online, setOnline] = useState(true);
    useEffect(() => {
        const update = () => setOnline(navigator.onLine);
        update();
        window.addEventListener("online", update);
        window.addEventListener("offline", update);
        return () => {
            window.removeEventListener("online", update);
            window.removeEventListener("offline", update);
        };
    }, []);
    return online;
};
