import { useStore } from "@nanostores/react";

import { room } from "@/lib/share/roomSession";
import { keepScreenOn, wakeLockSupported } from "@/lib/wakeLock";

import { boxClass, checkClass } from "./hider/styles";

/** Only shown in a live room and where the browser can do it. */
export function KeepScreenOn() {
    const on = useStore(keepScreenOn);
    const $room = useStore(room);
    if (!$room || !wakeLockSupported()) return null;
    return (
        <label className={checkClass}>
            <input
                type="checkbox"
                role="switch"
                className={boxClass}
                checked={on}
                onChange={(e) => keepScreenOn.set(e.target.checked)}
            />
            Keep screen on
        </label>
    );
}
