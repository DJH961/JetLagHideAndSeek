/** For hiders: seekers are in the hiding zone. Silent, as sound gives away. */
import { useStore } from "@nanostores/react";
import { Flag, X } from "lucide-react";
import { atom } from "nanostores";
import { useEffect } from "react";

import { formatDistance } from "@/lib/edition";
import { endgame } from "@/lib/share/endgame";
import { roundCount } from "@/lib/share/gameEvents";

/** Who was in the zone when the hider hid the banner. */
const acknowledged = atom<string[]>([]);
roundCount.listen(() => acknowledged.set([]));

const distanceText = (value: number) =>
    value < 1000
        ? formatDistance({ value: Math.round(value), unit: "meters" })
        : formatDistance({ value: value / 1000, unit: "kilometers" });

export function EndgameBanner() {
    const inside = useStore(endgame);
    const seen = useStore(acknowledged);
    const active = inside.length > 0;
    const shown = inside.some((s) => !seen.includes(s.clientId));

    useEffect(() => {
        // Whoever left counts as new when they come back
        const ids = inside.map((s) => s.clientId);
        const kept = acknowledged.get().filter((id) => ids.includes(id));
        if (kept.length !== acknowledged.get().length) acknowledged.set(kept);
    }, [inside]);

    useEffect(() => {
        if (!active) return;
        // Only the map is shown in fullscreen, which would hide the banner
        if (document.fullscreenElement) void document.exitFullscreen();
        navigator.vibrate?.([400, 150, 400, 150, 800]);
    }, [active]);

    return (
        <>
            {/* Always there, so that it is read out once, when it starts */}
            <div role="alert" className="sr-only">
                {active && "Endgame. Seekers in your hiding zone."}
            </div>
            {active && !shown && (
                // What is below counts on this to keep clear of the notch
                <div className="shrink-0 bg-card pt-[env(safe-area-inset-top)]" />
            )}
            {shown && (
                <div className="relative z-[1040] shrink-0 bg-destructive pt-[env(safe-area-inset-top)] text-destructive-foreground">
                    <div className="mx-auto flex w-full max-w-2xl items-center gap-2 py-1 pl-4 pr-1">
                        <Flag aria-hidden className="size-6 shrink-0" />
                        <p className="min-w-0 flex-1 break-words">
                            <span className="block text-[17px] font-bold leading-tight">
                                Endgame: seekers in your zone
                            </span>
                            {inside.map((s) => (
                                <span
                                    key={s.clientId}
                                    className="block text-[13px] tabular-nums"
                                >
                                    {s.name}, {distanceText(s.metres)} from your
                                    station
                                </span>
                            ))}
                        </p>
                        <button
                            type="button"
                            aria-label="Hide"
                            className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive-foreground"
                            onClick={() =>
                                acknowledged.set(inside.map((s) => s.clientId))
                            }
                        >
                            <X aria-hidden className="size-5" />
                        </button>
                    </div>
                </div>
            )}
        </>
    );
}

/** What is left of the hidden banner, in the top row of the map. */
export function EndgameChip() {
    const inside = useStore(endgame);
    const seen = useStore(acknowledged);
    if (!inside.length || inside.some((s) => !seen.includes(s.clientId))) {
        return null;
    }
    return (
        <button
            type="button"
            aria-label="Seekers in your hiding zone. Show the endgame warning"
            onClick={() => acknowledged.set([])}
            className="pointer-events-auto flex size-10 shrink-0 items-center justify-center rounded-md border border-destructive-foreground bg-destructive text-destructive-foreground shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <Flag aria-hidden className="size-5" />
        </button>
    );
}
