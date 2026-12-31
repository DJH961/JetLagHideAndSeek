/** At the top of the map: the area which is on its way, or was just chosen. */
import { useStore } from "@nanostores/react";
import { LoaderCircle, TriangleAlert, X } from "lucide-react";
import { useEffect } from "react";

import { actionClass } from "@/components/hider/styles";
import { panel } from "@/lib/appearance";
import {
    areaChange,
    areaTitle,
    chosenArea,
    dropAreaChange,
    dropChosenArea,
    retryAreaChange,
} from "@/lib/areaChange";
import { lostWithArea } from "@/lib/game/clearing";
import { isLocked } from "@/lib/game/ledger";
import { drawArea, mapPick } from "@/lib/mapOverlays";
import { readGameArea } from "@/lib/share/mapState";
import { cn } from "@/lib/utils";

import { usePreload } from "./PreloadRow";

const barClass =
    "pointer-events-auto flex min-h-[52px] w-[calc(100%-4rem)] flex-wrap items-center gap-x-2 self-start rounded-md border border-input bg-card py-1 pl-3 pr-1 text-card-foreground shadow-md";

const SHOWN_MS = 10_000;

/** Says what has loaded by itself, and offers the rest. Once, and not for long. */
const ChosenBar = () => {
    const chosen = useStore(chosenArea);
    const locked = useStore(isLocked);
    const lost = useStore(lostWithArea);
    const onMap = useStore(panel) === "map";
    const picking = !!useStore(mapPick).pick;
    const drawing = useStore(drawArea);
    const { state, inRoom, short, action, act } = usePreload();
    // Questions asked meanwhile belong to the new area
    const undo = (!lost && chosen?.undo) || null;
    const shown =
        chosen &&
        onMap &&
        !locked &&
        !drawing &&
        !picking &&
        (chosen.suggest || undo);
    const busy =
        chosen?.stations === "loading" || (state === "loading" && !inRoom);

    useEffect(() => {
        if (!shown || busy) return;
        const timer = setTimeout(dropChosenArea, SHOWN_MS);
        return () => clearTimeout(timer);
    }, [chosen, !shown, busy, state]);

    if (!shown) return null;
    const { stations } = chosen;
    const loaded =
        stations === "loading"
            ? "Border loaded, loading the stations…"
            : stations === "failed"
              ? "Border loaded. Stations load when needed."
              : state === "ready"
                ? "Border, stations and map data are loaded."
                : "Border and stations are loaded.";
    const running = !inRoom && (state === "loading" || state === "failed");
    const offer = !inRoom && state !== "ready" && (chosen.suggest || running);
    return (
        <section data-area-chosen className={cn(barClass, "gap-y-1 pl-1")}>
            <button
                type="button"
                className="min-h-11 w-full break-words rounded-md px-2 text-left leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={dropChosenArea}
            >
                <span className="block text-[15px] font-semibold">
                    {chosen.name} is your game area
                </span>
                <span
                    role="status"
                    className="mt-0.5 block text-[13px] tabular-nums text-muted-foreground"
                >
                    {running ? short : loaded}
                    {inRoom &&
                        state !== "ready" &&
                        " Map data loads by itself."}
                </span>
                <span className="sr-only">Close</span>
            </button>
            {(undo || offer) && (
                <span className="flex w-full gap-1 [&>button]:flex-auto">
                    {undo && (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={undo}
                        >
                            Undo
                        </button>
                    )}
                    {offer && (
                        <button
                            type="button"
                            aria-label={
                                state === "none"
                                    ? undefined
                                    : `${action}: map data`
                            }
                            className={actionClass}
                            onClick={act}
                        >
                            {state === "none" ? "Preload map data" : action}
                        </button>
                    )}
                </span>
            )}
        </section>
    );
};

export const AreaChangeBar = () => {
    const change = useStore(areaChange);
    if (!change) return <ChosenBar />;
    const failed = change.state === "failed";
    const Icon = failed ? TriangleAlert : LoaderCircle;
    return (
        <section role="status" data-area-change className={barClass}>
            <Icon
                aria-hidden
                className={`size-5 shrink-0 ${failed ? "text-destructive" : "animate-spin motion-reduce:animate-none"}`}
            />
            <p className="min-w-0 flex-[1_1_7rem] break-words leading-tight">
                <span className="block text-[15px] font-semibold">
                    {failed
                        ? `Could not load ${change.name}`
                        : `Loading ${change.name}…`}
                </span>
                <span className="block text-[13px] text-muted-foreground">
                    {areaTitle(readGameArea())} stays
                    {failed ? "." : " until it is here."}
                </span>
            </p>
            {failed && (
                <button
                    type="button"
                    className={`${actionClass} shrink-0`}
                    onClick={retryAreaChange}
                >
                    Try again
                </button>
            )}
            <button
                type="button"
                aria-label={failed ? "Close" : `Do not load ${change.name}`}
                className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={dropAreaChange}
            >
                <X className="size-5" aria-hidden />
            </button>
        </section>
    );
};
