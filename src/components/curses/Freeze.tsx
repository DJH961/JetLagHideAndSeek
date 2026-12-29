/** Seekers who must stay where they are: a line on top, and a warning. */
import { useStore } from "@nanostores/react";
import { Snowflake } from "lucide-react";
import { useEffect, useRef } from "react";

import { distanceText } from "@/components/EndgameBanner";
import { noticeToast } from "@/components/game/NoticeToast";
import { Top } from "@/components/game/Top";
import { actionClass } from "@/components/hider/styles";
import { here } from "@/lib/game/cursePlace";
import { raiseFlag } from "@/lib/game/flags";
import {
    type Freeze,
    FREEZE_M,
    freezeHere,
    freezeNow,
    freezeSpot,
    strayed,
} from "@/lib/game/freeze";
import { curses, gameClock, gameNow, second } from "@/lib/game/ledger";
import { formatClock } from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { mapOverlays } from "@/lib/mapOverlays";
import { currentFix } from "@/lib/share/seekerLocation";
import { RANK } from "@/lib/topItems";

const AWAY_MS = 60_000;

/** Out of reach, whatever the GPS is off by. */
const isAway = (id: string) => {
    const metres = strayed(id);
    return metres !== null && metres > FREEZE_M + (currentFix()?.accuracy ?? 0);
};

export const FreezeLine = () => {
    const now = useStore(second) || gameNow();
    useStore(curses);
    useStore(gameClock);
    const hiding = useStore(hider).enabled;
    const freeze = hiding ? null : freezeNow(now);
    const last = useRef<{ freeze: Freeze | null; away: boolean }>({
        freeze: null,
        away: false,
    });
    const id = freeze?.id;
    const away = !!id && isAway(id);

    useEffect(() => {
        if (id && !freezeSpot(id)) freezeHere(id);
        const spot = id ? freezeSpot(id) : undefined;
        mapOverlays.setKey(
            "freeze",
            spot
                ? [
                      {
                          type: "point",
                          kind: "place",
                          id: "freeze",
                          ...spot,
                          label: "Stay here",
                          permanent: true,
                      },
                  ]
                : undefined,
        );
    }, [id, freezeSpot(id ?? "")?.lat, id && !freezeSpot(id) ? now : 0]);

    useEffect(() => {
        const was = last.current;
        last.current = { freeze, away };
        const tell = (title: string, detail: string) => {
            navigator.vibrate?.([300, 100, 300]);
            noticeToast(Snowflake, title, {
                detail,
                toastId: "freeze",
                autoClose: 10_000,
            });
        };
        if (away && !was.away) {
            tell("You are frozen", "Go back to where you were");
        } else if (!freeze && was.freeze) {
            tell(
                "No longer frozen",
                isAway(was.freeze.id)
                    ? "Go on from where you were frozen"
                    : "You can go on",
            );
        }
    }, [id, away]);

    // A minute to go back, then the hiders are told
    useEffect(() => {
        if (!away || !id) return;
        const timer = setTimeout(
            () =>
                raiseFlag(`frozen-${id}`, {
                    title: "Seekers may have moved while frozen",
                }),
            AWAY_MS,
        );
        return () => clearTimeout(timer);
    }, [id, away]);

    if (!freeze) return null;
    const metres = strayed(freeze.id);
    return (
        <div
            role="status"
            className="flex min-h-11 w-full items-center gap-2 px-3"
        >
            <Top
                id="frozen"
                rank={away ? RANK.away : RANK.frozen}
                Icon={Snowflake}
                text={
                    away ? `Go back, ${distanceText(metres!)} off` : "Stay here"
                }
                end={
                    !away && Number.isFinite(freeze.until)
                        ? formatClock(freeze.until - now)
                        : undefined
                }
                tone={away ? "warn" : "ask"}
            />
            <Snowflake aria-hidden className="size-4 shrink-0" />
            <p className="min-w-0 flex-1 text-[15px] font-semibold leading-tight tabular-nums">
                {away
                    ? `Go back, ${distanceText(metres!)} off`
                    : "Stay where you are"}
                <span className="block text-[13px] font-normal">
                    {freeze.why}
                    {Number.isFinite(freeze.until) &&
                        `, ${formatClock(freeze.until - now)} left`}
                </span>
            </p>
            {here() && (
                <button
                    type="button"
                    className={`${actionClass} shrink-0 px-2 text-[13px]`}
                    onClick={() => freezeHere(freeze.id)}
                >
                    Got off here
                </button>
            )}
        </div>
    );
};
