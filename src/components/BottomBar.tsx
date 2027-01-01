import { useStore } from "@nanostores/react";

import {
    CircleHelp,
    Gamepad2,
    House,
    Settings,
    TrainFront,
} from "@/components/icons";
import { hiderStationsTab, type Panel, panel } from "@/lib/appearance";
import { questions } from "@/lib/context";
import { asks, replies } from "@/lib/game/ledger";
import { needsYou } from "@/lib/game/needsYou";
import { replaced } from "@/lib/game/replaced";
import { hider } from "@/lib/hider";
import { curseTitle } from "@/lib/questionStyle";
import { players } from "@/lib/share/gameRoom";
import { room, roomStatus } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { ROOM_STATES } from "./share/roomStates";

/** The map is always there: closing a panel goes back to it. */
const TABS = [
    { id: "questions", label: "Questions", icon: CircleHelp },
    { id: "stations", label: "Stations", icon: TrainFront },
    { id: "hider", label: "Hideout", icon: House },
    { id: "share", label: "Game", icon: Gamepad2 },
    { id: "settings", label: "Settings", icon: Settings },
] as const satisfies { id: Panel; label: string; icon: unknown }[];

export const BottomBar = () => {
    const $panel = useStore(panel);
    const list = useStore(questions);
    const { enabled } = useStore(hider);
    const $asks = useStore(asks);
    const $replies = useStore(replies);
    // A randomized question was never asked
    const gone = useStore(replaced).size;
    const inRoom = !!useStore(room);
    const { state } = useStore(roomStatus);
    const online = useStore(players).length;
    const waiting = useStore(needsYou).count;
    // Said in words; only trouble changes the icon
    const live = inRoom
        ? ROOM_STATES[state === "gone" || state === "offline" ? state : "live"]
        : null;
    const counts: Partial<Record<Panel, number>> = {
        // Hiders in a room are told how many are waiting for them
        questions:
            inRoom && enabled
                ? $asks.filter((a) => !$replies.some((r) => r.key === a.key))
                      .length
                : list.filter((q) => !curseTitle(q)).length +
                  $asks.filter((a) => a.type === "photo").length -
                  gone,
        share: waiting,
    };
    const withStations = useStore(hiderStationsTab);
    // Hiders have their tab in place of the stations, unless they want both
    const tabs = TABS.filter(({ id }) =>
        id === "hider"
            ? enabled
            : id !== "stations" || !enabled || withStations,
    ).map((tab) =>
        tab.id === "share" && live && live !== ROOM_STATES.live
            ? { ...tab, icon: live.icon }
            : tab,
    );

    return (
        <nav
            aria-label="Main"
            className="relative z-[1031] shrink-0 border-t bg-card pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
        >
            <ul className="mx-auto flex h-14 max-w-2xl">
                {tabs.map(({ id, label, icon: Icon }) => (
                    <li key={id} className="flex min-w-0 flex-auto basis-0">
                        <button
                            type="button"
                            aria-current={$panel === id ? "page" : undefined}
                            aria-label={
                                id === "share" && live
                                    ? `Game, ${live.short.toLowerCase()}, ${online} ${online === 1 ? "player" : "players"}${waiting ? `, ${waiting} waiting for you` : ""}`
                                    : undefined
                            }
                            data-tutorial-id={`nav-${id}`}
                            onClick={() =>
                                panel.set($panel === id ? "map" : id)
                            }
                            className={cn(
                                "flex w-full flex-col items-center justify-center gap-0.5 font-show text-[11px] leading-4 max-[359px]:text-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                                $panel === id
                                    ? "text-foreground"
                                    : "text-muted-foreground",
                            )}
                        >
                            <span
                                className={cn(
                                    "relative flex h-7 w-11 items-center justify-center rounded-md",
                                    $panel === id &&
                                        "bg-primary text-primary-foreground",
                                )}
                            >
                                <Icon className="size-5" aria-hidden />
                                {!!counts[id] && (
                                    <span className="absolute -right-1 -top-1 min-w-4 rounded-full border border-card bg-foreground px-1 text-center font-sans text-xs font-semibold leading-4 tabular-nums text-card">
                                        {counts[id]}
                                    </span>
                                )}
                            </span>
                            {label}
                        </button>
                    </li>
                ))}
            </ul>
        </nav>
    );
};
