/** For hiders only: how far each seeker is, worked out on this phone. */
import { useStore } from "@nanostores/react";
import { ClipboardCopy } from "lucide-react";

import { distanceText } from "@/components/EndgameBanner";
import { GoogleMapsLink } from "@/components/GoogleMapsLink";
import { copyCoordinates } from "@/lib/copyCoordinates";
import { hider } from "@/lib/hider";
import { seekerDistances } from "@/lib/seekersOnMap";
import { clockTick, serverNow } from "@/lib/share/endgame";
import { players } from "@/lib/share/gameRoom";
import { cn } from "@/lib/utils";

import { actionClass } from "./styles";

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
            <ul className="flex flex-col gap-1.5">
                {found.seekers.map((s) => (
                    <li key={s.clientId} className="flex flex-col gap-1">
                        <div className="flex items-baseline gap-2 tabular-nums">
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
                        </div>
                        {s.place && (
                            <div className="flex gap-2 [&>*]:min-w-0 [&>*]:flex-1">
                                <button
                                    type="button"
                                    aria-label={`Copy the coordinates of ${s.name}`}
                                    className={cn(
                                        actionClass,
                                        "px-2 text-[13px]",
                                    )}
                                    onClick={() => copyCoordinates(s.place!)}
                                >
                                    <ClipboardCopy
                                        aria-hidden
                                        className="size-4 shrink-0"
                                    />
                                    Coordinates
                                </button>
                                <GoogleMapsLink
                                    at={s.place}
                                    name={s.name}
                                    className="px-2 text-[13px]"
                                />
                            </div>
                        )}
                    </li>
                ))}
            </ul>
        </section>
    );
}
