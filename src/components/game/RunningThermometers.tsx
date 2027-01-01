/** For hiders: thermometers under way, which have no answer yet. */
import { useStore } from "@nanostores/react";

import { BUTTON } from "@/components/cards/shared";
import { MapPin } from "@/components/icons";
import { formatCoordinates } from "@/components/LatLngPicker";
import { TypeIcon } from "@/components/TypeIcon";
import { panel } from "@/lib/appearance";
import { leafletMapContext, questions } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { gameClock, travels } from "@/lib/game/ledger";
import type { Travel } from "@/lib/game/model";
import { hider, hidesLocation } from "@/lib/hider";
import { stageOf } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { travelNews } from "@/lib/travelPreview";
import type { Question } from "@/maps/schema";

/**
 * Those of the seekers which are still under way. Hiders do not have the
 * seekers' draft, so this goes by the records of the starts.
 */
export const runningTravels = (
    all: Travel[],
    asked: Question[],
    over: boolean,
) =>
    over
        ? []
        : all.filter(
              (t) =>
                  !asked.some((q) => q.key === t.key && stageOf(q) !== "draft"),
          );

export const useRunningThermometers = () => {
    const all = useStore(travels);
    const asked = useStore(questions);
    const over = useStore(gameClock)?.foundAt != null;
    const hiding = useStore(hider).enabled;
    const inRoom = !!useStore(room);
    return hiding && inRoom ? runningTravels(all, asked, over) : [];
};

const Running = ({ travel }: { travel: Travel }) => {
    const { from, distance, at } = travel;
    const news = useStore(travelNews)[travel.key];
    const hidden = useStore(hidesLocation);
    const since = new Date(at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
    });
    return (
        <section className="flex items-center gap-2 rounded-md border border-dashed border-foreground/50 bg-card p-2">
            <TypeIcon type="thermometer" className="size-6 shrink-0" />
            <div className="min-w-0 flex-1">
                <h3 className="text-[15px] font-semibold leading-tight">
                    Thermometer running, at least {formatDistance(distance)},
                    since {since}
                </h3>
                <p className="text-[13px] tabular-nums">
                    {news?.walked
                        ? `${news.who}: ${news.walked}`
                        : "No seeker shares a location now"}
                    {news?.side && !hidden && `. You would be ${news.side}`}
                </p>
                <p className="text-xs tabular-nums text-muted-foreground">
                    Start {formatCoordinates(from.lat, from.lng)}
                </p>
            </div>
            <button
                type="button"
                aria-label="Show the start on the map"
                className={`${BUTTON} min-w-11 shrink-0`}
                onClick={() => {
                    panel.set("map");
                    leafletMapContext.get()?.setView([from.lat, from.lng], 15);
                }}
            >
                <MapPin aria-hidden className="size-5" />
            </button>
        </section>
    );
};

export const RunningThermometers = ({ className }: { className?: string }) => {
    const running = useRunningThermometers();
    if (running.length === 0) return null;
    return (
        <div className={`flex flex-col gap-2 ${className ?? ""}`}>
            {running.map((travel) => (
                <Running key={travel.key} travel={travel} />
            ))}
        </div>
    );
};
