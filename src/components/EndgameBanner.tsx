/**
 * For hiders: one calm line about the endgame, which updates in place however often
 * it starts and stops. Silent, as sound gives away.
 */
import { useStore } from "@nanostores/react";
import { computed } from "nanostores";
import { useEffect } from "react";

import { Flag, TriangleAlert } from "@/components/icons";
import { formatDistance } from "@/lib/edition";
import { second } from "@/lib/game/ledger";
import { formatClock } from "@/lib/game/model";
import {
    type EndgameSpan,
    hider,
    type HiderState,
    hidesLocation,
    runningEndgame,
} from "@/lib/hider";
import {
    awayFromSpot,
    awayFromZone,
    awayWarning,
    spotHeld,
} from "@/lib/hiderController";
import { openPage } from "@/lib/panelPages";
import { showMyZone, stationSearch, stopSearch } from "@/lib/searchStation";
import { clockTick, endgame, serverNow } from "@/lib/share/endgame";
import { markSeen, RANK, topOpen } from "@/lib/topItems";

import { Line, lineAction, lineMain } from "./game/Line";
import { Top } from "./game/Top";
import { GpsNote, GpsWrong } from "./hider/GpsWrong";
import { actionClass } from "./hider/styles";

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

const wallTime = (at: number) =>
    new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** The countdown until the seekers are told; null when there is none. */
export const useAwayCountdown = () => {
    const warning = useStore(awayWarning);
    useStore(second);
    return warning && !warning.sentAt
        ? formatClock(Math.max(0, warning.dueAt - Date.now()))
        : null;
};

/** When the seekers are told that a hider left, or when they were. */
export const AwayNote = () => {
    const warning = useStore(awayWarning);
    const left = useAwayCountdown();
    if (!warning) return null;
    if (warning.sentAt) {
        return (
            <span className="block font-semibold">
                Seekers were told at {wallTime(warning.sentAt)} that you may
                have moved, not where.
            </span>
        );
    }
    const far = distanceText(warning.atOnce);
    return (
        <span className="block">
            <b className="tabular-nums">
                {warning.dueAt > Date.now()
                    ? `Seekers are told in ${left}`
                    : "Seekers are told any moment"}
            </b>
            , or at once if you are more than {far}{" "}
            {warning.from === "spot" ? "from your spot" : "outside your zone"}.
            They learn that you may have moved, not where.
        </span>
    );
};

/** For a hider out of their zone. Where that is stays out of the row. */
export function ZoneWarning() {
    const away = useStore(awayFromZone);
    const left = useAwayCountdown();
    if (useStore(hidesLocation) || !(away > 0)) return null;
    return (
        <>
            <Top
                id="zone"
                rank={RANK.away}
                Icon={TriangleAlert}
                text="Back to your zone"
                end={left ?? undefined}
                tone="warn"
            />
            <Line
                id="zone"
                Icon={TriangleAlert}
                tone="warn"
                title="Go back to your zone"
                detail={
                    <>
                        You are {distanceText(away)} outside
                        <AwayNote />
                        <GpsNote />
                    </>
                }
            >
                <GpsWrong />
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => {
                        showMyZone();
                        topOpen.set(false);
                    }}
                >
                    See my zone
                </button>
            </Line>
        </>
    );
}

/** What the endgame asks of the hider now. */
export const endgameTask = (
    { spot, spotFixed }: HiderState,
    away: number,
    fixed: boolean,
) =>
    away > 0
        ? "Go back to your spot"
        : !spot
          ? "Set your spot"
          : fixed
            ? "Stay at your spot"
            : spotFixed
              ? "Endgame"
              : "Confirm your spot";

export function EndgameBanner() {
    const news = useStore(endgameNews);
    const inside = useStore(endgame);
    const state = useStore(hider);
    const span = runningEndgame(state);
    const away = useStore(awayFromSpot);
    const left = useAwayCountdown();

    useEffect(() => {
        // Only the map is shown in fullscreen, which would hide the banner
        if (span && document.fullscreenElement) void document.exitFullscreen();
    }, [!!span]);

    const fixed = useStore(spotHeld);
    const zoneView = !!useStore(stationSearch)?.hider;
    const since =
        span &&
        `Endgame since ${timeText(span.from)}${span.by === "hand" ? ", started by you" : ""}`;
    // First what to do, then why
    const title = span
        ? endgameTask(state, away, fixed)
        : inside.length
          ? "Seekers in your zone"
          : "Endgame over";
    const detail = span
        ? away > 0
            ? `You are ${distanceText(away)} away from it`
            : since
        : inside.length
          ? "No endgame: new questions are from your station"
          : "You may move inside your zone. New questions are from your station";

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
        openPage("hider", "place", "half");
        topOpen.set(false);
    };
    const unset = !!span && !state.spotFixed;
    // Its own sheet has asked about the spot, so no second notice up here
    const calm = !!span && !unset && !(away > 0);
    useEffect(() => {
        if (calm && state.endgameSeen === span.from) markSeen("endgame");
    }, [calm, state.endgameSeen]);

    if (!news) return null;
    return (
        <>
            <Top
                id="endgame"
                rank={away > 0 ? RANK.away : RANK.endgame}
                Icon={away > 0 ? TriangleAlert : Flag}
                text={short}
                end={away > 0 ? (left ?? undefined) : undefined}
                tone={away > 0 ? "warn" : unset ? "ask" : undefined}
                // Then only the flag: questions and curses matter more
                quiet={calm}
                about={
                    span
                        ? [
                              "endgame",
                              ...(away > 0 ? ["away"] : []),
                              ...(unset ? ["spot"] : []),
                          ]
                        : [inside.length ? "inside" : "over"]
                }
                onTap={unset ? toSpot : undefined}
            />
            <Line
                id="endgame"
                Icon={away > 0 ? TriangleAlert : Flag}
                tone={away > 0 ? "warn" : unset ? "ask" : undefined}
                title={title}
                detail={
                    <>
                        {detail}
                        {away > 0 && (
                            <>
                                <AwayNote />
                                <GpsNote />
                            </>
                        )}
                        {inside.map((s) => (
                            <span key={s.clientId} className="block">
                                {s.name}, {distanceText(s.metres)} from your
                                station
                            </span>
                        ))}
                    </>
                }
                action={
                    unset ? (
                        <button
                            type="button"
                            className={lineMain}
                            onClick={toSpot}
                        >
                            {state.spot ? "Check spot" : "Set spot"}
                        </button>
                    ) : (
                        !(away > 0) &&
                        (span || zoneView) && (
                            <button
                                type="button"
                                className={lineAction}
                                onClick={() => {
                                    (zoneView ? stopSearch : showMyZone)();
                                    topOpen.set(false);
                                }}
                            >
                                {zoneView ? "Whole map" : "See my zone"}
                            </button>
                        )
                    )
                }
            >
                {away > 0 && (
                    <>
                        <GpsWrong />
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => {
                                showMyZone();
                                topOpen.set(false);
                            }}
                        >
                            See my zone
                        </button>
                    </>
                )}
            </Line>
        </>
    );
}
