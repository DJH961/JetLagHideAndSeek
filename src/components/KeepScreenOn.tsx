import { useStore } from "@nanostores/react";

import { Smartphone } from "@/components/icons";
import { room } from "@/lib/share/roomSession";
import { keepScreenOn, wakeLockSupported } from "@/lib/wakeLock";

import { SwitchRow } from "./tabs/parts";

/** Only shown in a live room and where the browser can do it; within `Rows`. */
export function KeepScreenOn() {
    const on = useStore(keepScreenOn);
    const $room = useStore(room);
    if (!$room || !wakeLockSupported()) return null;
    return (
        <SwitchRow
            icon={Smartphone}
            title="Keep screen on"
            checked={on}
            onChange={(next) => keepScreenOn.set(next)}
        />
    );
}
