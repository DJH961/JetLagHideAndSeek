import { useStore } from "@nanostores/react";
import {
    CircleHelp,
    EyeOff,
    Map,
    Settings,
    Share2,
    TrainFront,
} from "lucide-react";

import { type Panel, panel } from "@/lib/appearance";
import { questions } from "@/lib/context";
import { cn } from "@/lib/utils";

export const PANELS = [
    { id: "map", label: "Map", icon: Map },
    { id: "questions", label: "Questions", icon: CircleHelp },
    { id: "stations", label: "Stations", icon: TrainFront },
    { id: "hider", label: "Hider", icon: EyeOff },
    { id: "share", label: "Share", icon: Share2 },
    { id: "settings", label: "Settings", icon: Settings },
] as const satisfies { id: Panel; label: string; icon: unknown }[];

export const BottomBar = () => {
    const $panel = useStore(panel);
    const count = useStore(questions).length;

    return (
        <nav
            aria-label="Main"
            className="relative z-[1031] shrink-0 border-t bg-card pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
        >
            <ul className="mx-auto flex h-14 max-w-2xl">
                {PANELS.map(({ id, label, icon: Icon }) => (
                    <li key={id} className="flex min-w-0 flex-auto basis-0">
                        <button
                            type="button"
                            aria-current={$panel === id ? "page" : undefined}
                            data-tutorial-id={`nav-${id}`}
                            onClick={() => panel.set(id)}
                            className={cn(
                                "flex w-full flex-col items-center justify-center gap-0.5 text-xs tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                                $panel === id
                                    ? "font-semibold text-foreground"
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
                                {id === "questions" && count > 0 && (
                                    <span className="absolute -right-1 -top-1 min-w-4 rounded-full border border-card bg-foreground px-1 text-center text-xs font-semibold leading-4 tabular-nums text-card">
                                        {count}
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
