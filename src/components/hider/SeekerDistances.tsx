/** For hiders only: how far each seeker is, worked out on this phone. */
import { useStore } from "@nanostores/react";

import { distanceText } from "@/components/EndgameBanner";
import { hider } from "@/lib/hider";
import { seekerDistances } from "@/lib/seekersOnMap";
import { clockTick, serverNow } from "@/lib/share/endgame";
import { players } from "@/lib/share/gameRoom";
import { cn } from "@/lib/utils";

const ageText = (age: number) => {
    const minutes = Math.floor(age / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    return `${Math.floor(minutes / 60)} h ago`;
};

export function SeekerDistances() {
    const state = useStore(hider);
    const everyone = useStore(players);
    useStore(clockTick);
    const found = seekerDistances(everyone, state, serverNow());
    if (!state.enabled || !found?.seekers.length) return null;
    return (
        <section className="text-[13px] leading-snug">
            <h3 className="text-muted-foreground">
                Seekers, from your {found.from}
            </h3>
            <ul>
                {found.seekers.map((s) => (
                    <li
                        key={s.clientId}
                        className="flex items-baseline gap-2 tabular-nums"
                    >
                        <span className="min-w-0 flex-1 truncate">
                            {s.name}
                        </span>
                        {s.metres === null ? (
                            <span className="shrink-0 text-muted-foreground">
                                No location shared
                            </span>
                        ) : (
                            <>
                                <b
                                    className={cn(
                                        "shrink-0",
                                        s.stale &&
                                            "font-normal text-muted-foreground",
                                    )}
                                >
                                    {distanceText(s.metres)}
                                </b>
                                <span className="shrink-0 text-muted-foreground">
                                    {s.stale && "Old: "}
                                    {ageText(s.age)}
                                </span>
                            </>
                        )}
                    </li>
                ))}
            </ul>
        </section>
    );
}
