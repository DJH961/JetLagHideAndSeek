/**
 * For hiders: one calm line about the endgame, which updates in place however often
 * it starts and stops. Silent, as sound gives away.
 */
import { useStore } from "@nanostores/react";
import { Flag, Map as MapIcon, ScanSearch, TriangleAlert } from "lucide-react";
import { computed } from "nanostores";
import { useEffect } from "react";

import { panel, panelSize } from "@/lib/appearance";
import { formatDistance } from "@/lib/edition";
import {
    type EndgameSpan,
    hider,
    hidesLocation,
    runningEndgame,
} from "@/lib/hider";
import {
    awayFromSpot,
    awayFromZone,
    isFixed,
    spotState,
} from "@/lib/hiderController";
import { showMyZone, stationSearch, stopSearch } from "@/lib/searchStation";
import { clockTick, endgame, serverNow } from "@/lib/share/endgame";
import { RANK, topOpen } from "@/lib/topItems";

import { Top } from "./game/Top";

/** How long the banner says that the endgame is over. */
const OVER_FOR_MS = 2 * 60_000;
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

export const timeText = (at: number) =>
    new Date(at - (serverNow() - Date.now())).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
    });

export const distanceText = (value: number) =>
    value < 1000
        ? formatDistance({ value: Math.round(value), unit: "meters" })
        : formatDistance({ value: value / 1000, unit: "kilometers" });

const bannerButton =
    "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md border border-input px-3 text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** For a hider out of their zone. Where that is stays out of the row. */
export function ZoneWarning() {
    const away = useStore(awayFromZone);
    if (useStore(hidesLocation) || !(away > 0)) return null;
    return (
        <div className="flex min-h-11 items-center gap-2 px-3">
            <Top
                id="zone"
                rank={RANK.away}
                Icon={TriangleAlert}
                text="Back to your zone"
                tone="warn"
            />
            <TriangleAlert aria-hidden className="size-4 shrink-0" />
            <p className="min-w-0 flex-1 text-[13px] leading-tight">
                <span className="block text-[15px] font-semibold">
                    You left your hiding zone
                </span>
                {distanceText(away)} outside. If you stay out, the seekers are
                told that you may have moved, not where.
            </p>
        </div>
    );
}

export function EndgameBanner() {
    const news = useStore(endgameNews);
    const inside = useStore(endgame);
    const state = useStore(hider);
    const span = runningEndgame(state);
    const away = useStore(awayFromSpot);

    useEffect(() => {
        // Only the map is shown in fullscreen, which would hide the banner
        if (span && document.fullscreenElement) void document.exitFullscreen();
    }, [!!span]);

    const fixed = isFixed(useStore(spotState));
    const zoneView = !!useStore(stationSearch)?.hider;
    const since = span && `Since ${timeText(span.from)}`;
    // First what to do, then why
    const title = span
        ? away > 0
            ? "Go back to your spot"
            : !state.spot
              ? "Endgame: set your spot"
              : fixed
                ? "Endgame: stay at your spot"
                : state.spotFixed
                  ? "Endgame"
                  : "Endgame: confirm your spot"
        : inside.length
          ? "Seekers in your zone"
          : "Endgame over: you may move again";
    const detail = span
        ? away > 0
            ? `You are ${distanceText(away)} away from it.`
            : `${since}, ${span.by === "hand" ? "started by you" : "seekers are in your zone"}`
        : inside.length
          ? "No endgame: new questions are from your station"
          : "Inside your zone. New questions are from your station";

    // For the row on top, where there is only room for what to do
    const short = span
        ? away > 0
            ? "Back to your spot"
            : !state.spot
              ? "Set your spot"
              : fixed
                ? "Endgame: stay"
                : state.spotFixed
                  ? "Endgame"
                  : "Confirm your spot"
        : inside.length
          ? "Seekers in your zone"
          : "Endgame over";
    const toSpot = () => {
        panelSize.set("half");
        panel.set("hider");
        topOpen.set(false);
    };
    const unset = !!span && !state.spotFixed;

    if (!news) return null;
    return (
        <div className="flex items-center gap-2 py-1 pl-3 pr-1">
            <Top
                id="endgame"
                rank={away > 0 ? RANK.away : RANK.endgame}
                Icon={Flag}
                text={short}
                tone={away > 0 ? "warn" : span ? "ask" : undefined}
                onTap={unset ? toSpot : undefined}
            />
            <Flag aria-hidden className="size-4 shrink-0" />
            <p className="min-w-0 flex-1 break-words text-[13px] leading-tight">
                <span className="block text-[15px] font-semibold">{title}</span>
                {detail}
                {inside.map((s) => (
                    <span key={s.clientId} className="block tabular-nums">
                        {s.name}, {distanceText(s.metres)} from your station
                    </span>
                ))}
            </p>
            {unset ? (
                <button type="button" className={bannerButton} onClick={toSpot}>
                    {state.spot ? "Check spot" : "Set your spot"}
                </button>
            ) : (
                (span || zoneView) && (
                    <button
                        type="button"
                        className={bannerButton}
                        onClick={() => {
                            (zoneView ? stopSearch : showMyZone)();
                            topOpen.set(false);
                        }}
                    >
                        {zoneView ? (
                            <MapIcon aria-hidden className="size-4" />
                        ) : (
                            <ScanSearch aria-hidden className="size-4" />
                        )}
                        {zoneView ? "Whole map" : "My zone"}
                    </button>
                )
            )}
        </div>
    );
}
