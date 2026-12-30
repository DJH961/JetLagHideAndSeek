/** For hiders only: how far each seeker is, worked out on this phone. */
import { useStore } from "@nanostores/react";
import { ClipboardCopy } from "lucide-react";

import { distanceText } from "@/components/EndgameBanner";
import { GoogleMapsLink, smallIconClass } from "@/components/GoogleMapsLink";
import { copyCoordinates } from "@/lib/copyCoordinates";
import { hider } from "@/lib/hider";
import { seekerDistances, seekerTeams } from "@/lib/seekersOnMap";
import { clockTick, endgame, serverNow } from "@/lib/share/endgame";
import { players } from "@/lib/share/gameRoom";
import { teamText } from "@/lib/team";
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
    const inside = new Set(useStore(endgame).map((s) => s.clientId));
    useStore(clockTick);
    const found = seekerDistances(everyone, state, serverNow());
    if (!state.enabled || !found?.seekers.length) return null;
    return (
        <section className="text-[13px] leading-snug">
            <h3 className="text-muted-foreground">
                Seekers, from your {found.from}
            </h3>
            <ul className="flex flex-col">
                {seekerTeams(found.seekers, inside).map((group) => {
                    const names = teamText(group.seekers.map((s) => s.name));
                    return (
                        <li
                            key={group.seekers[0].clientId}
                            className="flex min-h-11 items-center gap-2 tabular-nums"
                        >
                            <span className="min-w-0 flex-1">
                                <span className="block truncate">{names}</span>
                                {group.inZone ? (
                                    <b className="block">In your zone</b>
                                ) : (
                                    group.place && (
                                        <span className="block text-muted-foreground">
                                            {group.stale && "Old: "}
                                            {ageText(group.age)}
                                        </span>
                                    )
                                )}
                            </span>
                            {group.metres === null ? (
                                <span className="shrink-0 text-muted-foreground">
                                    No location
                                </span>
                            ) : (
                                <b
                                    className={cn(
                                        "shrink-0 text-[17px]",
                                        group.stale &&
                                            "font-normal text-muted-foreground",
                                    )}
                                >
                                    {distanceText(group.metres)}
                                </b>
                            )}
                            {group.place && (
                                <span className="-mr-2 flex shrink-0">
                                    <button
                                        type="button"
                                        aria-label={`Copy the coordinates of ${names}`}
                                        title="Copy the coordinates"
                                        className={smallIconClass}
                                        onClick={() =>
                                            copyCoordinates(group.place!)
                                        }
                                    >
                                        <ClipboardCopy
                                            aria-hidden
                                            className="size-4 shrink-0"
                                        />
                                    </button>
                                    <GoogleMapsLink
                                        at={group.place}
                                        name={names}
                                    />
                                </span>
                            )}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
