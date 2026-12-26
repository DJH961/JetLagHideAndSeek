/** Keeps the screen on in a live room, if the user asks for it. */
import { persistentAtom } from "@nanostores/persistent";

import { room } from "@/lib/share/roomSession";

export const keepScreenOn = persistentAtom<boolean>("keepScreenOn", false, {
    encode: JSON.stringify,
    decode: JSON.parse,
});

export const wakeLockSupported = () =>
    typeof navigator !== "undefined" && "wakeLock" in navigator;

/** Returns the function which stops it again. */
export const startWakeLock = () => {
    if (!wakeLockSupported()) return () => {};
    let lock: WakeLockSentinel | null = null;
    let asking = false;
    let stopped = false;

    const wanted = () =>
        !stopped &&
        keepScreenOn.get() &&
        !!room.get() &&
        document.visibilityState === "visible";

    const update = async () => {
        if (!wanted()) {
            void lock?.release().catch(() => {});
            lock = null;
            return;
        }
        if (asking || (lock && !lock.released)) return;
        asking = true;
        try {
            lock = await navigator.wakeLock.request("screen");
        } catch {
            // Refused, for example on low battery; the next change retries
            lock = null;
        }
        asking = false;
        if (!wanted()) void update();
    };

    const stops = [keepScreenOn.listen(update), room.listen(update)];
    // The system drops the lock when the app is left
    document.addEventListener("visibilitychange", update);
    void update();
    return () => {
        stopped = true;
        stops.forEach((stop) => stop());
        document.removeEventListener("visibilitychange", update);
        void update();
    };
};
