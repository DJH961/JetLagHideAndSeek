/** How the hider's spot stands, for its one row and the sign of the Hideout. */
import { useStore } from "@nanostores/react";
import {
    Clock,
    Footprints,
    Lock,
    type LucideIcon,
    TriangleAlert,
} from "lucide-react";

import { distanceText } from "@/components/EndgameBanner";
import { hider } from "@/lib/hider";
import {
    followGps,
    gpsView,
    isFixed,
    lockAdvice,
    lockedAway,
    spotState,
} from "@/lib/hiderController";
import { clockTick } from "@/lib/share/endgame";
import { spotLine, STILL_MS } from "@/lib/spotGps";

export interface SpotRow {
    icon?: LucideIcon;
    text: string;
    /** Something to do, which lights up. */
    asks?: "lock" | "follow" | "gps";
    following: boolean;
    /** GPS does not move it, by the lock or as it was set by hand. */
    locked: boolean;
}

export const useSpotRow = (): SpotRow => {
    const { spot } = useStore(hider);
    const follows = useStore(followGps);
    const view = useStore(gpsView);
    const advice = useStore(lockAdvice);
    const away = useStore(lockedAway);
    const fixed = isFixed(useStore(spotState));
    // The age counts on
    useStore(clockTick);

    const row = { following: follows, locked: !follows && !!spot };
    if (fixed) return { ...row, icon: Lock, text: "Fixed for the endgame" };
    if (away > 0) {
        return {
            ...row,
            icon: TriangleAlert,
            text: `${distanceText(away)} away from you`,
            asks: "follow",
        };
    }
    if (advice?.why === "near") {
        return {
            ...row,
            icon: Footprints,
            text: "Seekers are close. At your spot?",
            asks: spot ? "lock" : "gps",
        };
    }
    if (advice) {
        return {
            ...row,
            icon: Clock,
            text: `Not moved for ${STILL_MS / 60_000} min`,
            asks: "lock",
        };
    }
    if (row.locked) {
        return { ...row, icon: Lock, text: "Locked" };
    }
    return {
        ...row,
        icon: view.state === "blocked" ? TriangleAlert : undefined,
        text: spotLine(spot, view, follows, Date.now(), (m) =>
            distanceText(m).replace(" ", "\u00a0"),
        ),
    };
};
