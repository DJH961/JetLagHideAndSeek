/**
 * For hiders: one calm banner about the endgame, which updates in place however
 * often it starts and stops. Silent, as sound gives away.
 */
import { useStore } from "@nanostores/react";
import { Flag, X } from "lucide-react";
import { atom, computed } from "nanostores";
import { useEffect } from "react";

import { panel, panelSize } from "@/lib/appearance";
import { formatDistance } from "@/lib/edition";
import {
    type EndgameSpan,
    hider,
    hidesLocation,
    runningEndgame,
} from "@/lib/hider";
import { awayFromSpot } from "@/lib/hiderController";
import { clockTick, endgame, serverNow } from "@/lib/share/endgame";
import { roundCount } from "@/lib/share/gameEvents";
import { cn } from "@/lib/utils";

/** When the banner was last hidden, in server milliseconds. */
const hiddenAt = atom(0);
roundCount.listen(() => hiddenAt.set(0));

/** How long the banner says that the endgame is over. */
const OVER_FOR_MS = 2 * 60_000;
/** A start this soon after hiding stays hidden. */
const QUIET_MS = 5 * 60_000;

const lastSpan = (spans: EndgameSpan[] | undefined) =>
    spans?.[spans.length - 1] ?? null;

/** Whether there is anything to say. */
export const endgameNews = computed(
    [hider, endgame, hidesLocation, clockTick],
    (state, inside, hidden) => {
        // The seekers are on the map, so it would tell where the zone is
        if (!state.enabled || hidden) return false;
        const last = lastSpan(state.endgameSpans);
        return (
            inside.length > 0 ||
            !!runningEndgame(state) ||
            (!!last?.to && serverNow() - last.to < OVER_FOR_MS)
        );
    },
);

/** Whether the X took it away for now. */
const isHidden = (state: { endgameSpans?: EndgameSpan[] }, at: number) => {
    const last = lastSpan(state.endgameSpans);
    if (!at) return false;
    return !last || last.from - at < QUIET_MS;
};

export const timeText = (at: number) =>
    new Date(at - (serverNow() - Date.now())).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
    });

export const distanceText = (value: number) =>
    value < 1000
        ? formatDistance({ value: Math.round(value), unit: "meters" })
        : formatDistance({ value: value / 1000, unit: "kilometers" });

export function EndgameBanner() {
    const news = useStore(endgameNews);
    const inside = useStore(endgame);
    const state = useStore(hider);
    const hidden = isHidden(state, useStore(hiddenAt));
    const span = runningEndgame(state);
    const away = useStore(awayFromSpot);
    const last = lastSpan(state.endgameSpans);

    useEffect(() => {
        // Only the map is shown in fullscreen, which would hide the banner
        if (span && document.fullscreenElement) void document.exitFullscreen();
    }, [!!span]);

    const title = span
        ? `Endgame since ${timeText(span.from)}`
        : inside.length
          ? "Seekers in your zone"
          : `Endgame over since ${timeText(last?.to ?? 0)}`;
    const detail = span
        ? away > 0
            ? `You are ${distanceText(away)} from your spot. Go back.`
            : span.by === "hand"
              ? "Started by you"
              : "Seekers are in your zone"
        : inside.length
          ? "No endgame: new questions are from your station"
          : "New questions are from your station";

    return (
        <>
            {/* Always there, so that it is read out when it changes */}
            <div role="status" className="sr-only">
                {news && `${title}. ${detail}.`}
            </div>
            {news && hidden && (
                // What is below counts on this to keep clear of the notch
                <div className="shrink-0 bg-card pt-[env(safe-area-inset-top)]" />
            )}
            {news && !hidden && (
                <div className="relative z-[1040] shrink-0 border-b-4 border-destructive bg-card pt-[env(safe-area-inset-top)] text-card-foreground">
                    <div className="mx-auto flex w-full max-w-2xl items-center gap-2 py-1 pl-4 pr-1 max-[359px]:pl-2">
                        <Flag
                            aria-hidden
                            className="size-6 shrink-0 max-[359px]:hidden"
                        />
                        <p className="min-w-0 flex-1 break-words leading-tight">
                            <span className="block text-[17px] font-bold max-[359px]:truncate max-[359px]:text-[13px]">
                                {title}
                            </span>
                            <span
                                className={cn(
                                    "block text-[13px] max-[359px]:truncate max-[359px]:text-[11px]",
                                    // The seeker below says the same
                                    span &&
                                        inside.length > 0 &&
                                        "max-[359px]:hidden",
                                )}
                            >
                                {detail}
                            </span>
                            {inside.map((s, i) => (
                                <span
                                    key={s.clientId}
                                    className={cn(
                                        "block text-[13px] tabular-nums max-[359px]:truncate max-[359px]:text-[11px]",
                                        // Two lines are all there is room for
                                        (!span || i > 0) &&
                                            "max-[359px]:hidden",
                                    )}
                                >
                                    {s.name}, {distanceText(s.metres)} from your
                                    station
                                </span>
                            ))}
                        </p>
                        {span && !state.spot && (
                            <button
                                type="button"
                                className="min-h-11 shrink-0 rounded-md border border-input px-3 text-[13px] font-semibold max-[359px]:px-2 max-[359px]:text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() => {
                                    panelSize.set("half");
                                    panel.set("hider");
                                }}
                            >
                                Set your spot
                            </button>
                        )}
                        <button
                            type="button"
                            aria-label="Hide"
                            className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() =>
                                hiddenAt.set(Math.round(serverNow()))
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
    const news = useStore(endgameNews);
    const state = useStore(hider);
    const hidden = isHidden(state, useStore(hiddenAt));
    if (!news || !hidden) return null;
    return (
        <button
            type="button"
            aria-label="Show the endgame banner"
            onClick={() => hiddenAt.set(0)}
            className="pointer-events-auto flex size-11 shrink-0 items-center justify-center rounded-md border-2 border-destructive bg-card text-card-foreground shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <Flag aria-hidden className="size-5" />
        </button>
    );
}
