/** How the hider's spot stands, for its one row and the sign of the Hideout. */
import { useStore } from "@nanostores/react";
import {
    Footprints,
    Hand,
    Lock,
    type LucideIcon,
    TriangleAlert,
} from "lucide-react";

import { distanceText } from "@/components/EndgameBanner";
import { hider } from "@/lib/hider";
import {
    gpsView,
    lockAdvice,
    spotAway,
    type SpotMode,
    spotMode,
} from "@/lib/hiderController";
import { clockTick } from "@/lib/share/endgame";
import { spotLine } from "@/lib/spotGps";

export interface SpotRow {
    icon?: LucideIcon;
    text: string;
    /** Something to do, which lights up. */
    asks?: "lock" | "unlock" | "follow" | "gps";
    mode: SpotMode;
}

/** What it is, where GPS does not move the spot. */
export const HELD: Record<
    Exclude<SpotMode, "follows" | "off">,
    { icon?: LucideIcon; text: string }
> = {
    hand: { icon: Hand, text: "Set by hand" },
    ignored: { text: "GPS is ignored, as you said it is wrong" },
    lock: { icon: Lock, text: "Locked, stays until you unlock it" },
    endgame: { icon: Lock, text: "Stays here for the endgame" },
};

export const useSpotRow = (): SpotRow => {
    const { spot } = useStore(hider);
    const mode = useStore(spotMode);
    const view = useStore(gpsView);
    const advice = useStore(lockAdvice);
    const away = useStore(spotAway);
    // The age counts on
    useStore(clockTick);

    if (mode === "endgame") return { mode, ...HELD.endgame };
    if (away > 0) {
        const set =
            mode === "off"
                ? ""
                : `${mode === "lock" ? "Locked" : HELD.hand.text}, `;
        return {
            mode,
            icon: TriangleAlert,
            text: `${set}${distanceText(away)} away from you`,
            asks: mode === "lock" ? "unlock" : "follow",
        };
    }
    if (advice?.metres !== undefined) {
        return {
            mode,
            icon: Footprints,
            text: "Seekers are close. At your spot?",
            asks: spot ? "lock" : "gps",
        };
    }
    if (spot && mode !== "follows" && mode !== "off") {
        return { mode, ...HELD[mode] };
    }
    const line = spotLine(spot, view, mode === "follows", Date.now(), (m) =>
        distanceText(m).replace(" ", "\u00a0"),
    );
    return {
        mode,
        icon: view.state === "blocked" ? TriangleAlert : undefined,
        text: mode === "off" && spot ? `${line}, does not follow GPS` : line,
        // Here for a while
        ...(advice && spot && { asks: "lock" as const }),
    };
};
