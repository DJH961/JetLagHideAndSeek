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
import { openGameSetup } from "@/lib/gameTab";
import { drawArea, mapPick } from "@/lib/mapOverlays";
import { readGameArea } from "@/lib/share/mapState";

const barClass =
    "pointer-events-auto flex min-h-[52px] w-[calc(100%-4rem)] flex-wrap items-center gap-x-2 self-start rounded-md border border-input bg-card py-1 pl-3 pr-1 text-card-foreground shadow-md";

const SHOWN_MS = 10_000;

/** One line, once: it goes by itself, with a tap or with the next step. */
const ChosenLine = () => {
    const chosen = useStore(chosenArea);
    const locked = useStore(isLocked);
    const lost = useStore(lostWithArea);
    const onMap = useStore(panel) === "map";
    const picking = !!useStore(mapPick).pick;
    const drawing = useStore(drawArea);
    // Questions asked meanwhile belong to the new area
    const undo = (!lost && chosen?.undo) || null;
    const shown =
        chosen && !locked && !drawing && !picking && (chosen.suggest || undo);

    useEffect(() => {
        if (!shown || !onMap) return;
        const timer = setTimeout(dropChosenArea, SHOWN_MS);
        return () => clearTimeout(timer);
    }, [chosen, !shown, onMap]);

    if (!shown) return null;
    return (
        <section data-area-chosen className={barClass}>
            <button
                type="button"
                className="min-h-11 min-w-0 flex-[1_1_5.25rem] break-words text-left text-[15px] leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={dropChosenArea}
            >
                <span role="status">
                    <strong className="font-semibold">{chosen.name}</strong> is
                    your game area
                </span>
                <span className="sr-only">. Close</span>
            </button>
            <span className="flex shrink-0 gap-1">
                {undo && (
                    <button
                        type="button"
                        className={actionClass}
                        onClick={undo}
                    >
                        Undo
                    </button>
                )}
                {chosen.suggest && (
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => {
                            dropChosenArea();
                            openGameSetup();
                        }}
                    >
                        Set up
                    </button>
                )}
            </span>
        </section>
    );
};

export const AreaChangeBar = () => {
    const change = useStore(areaChange);
    if (!change) return <ChosenLine />;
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
