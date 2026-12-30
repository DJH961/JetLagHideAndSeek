import { persistentAtom } from "@nanostores/persistent";
import { useStore } from "@nanostores/react";
import { Check, Circle, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { panel } from "@/lib/appearance";
import { areaLabel } from "@/lib/areas";
import {
    mapGeoJSON,
    mapGeoLocation,
    polyGeoJSON,
    showTutorial,
} from "@/lib/context";
import { openGameSetup } from "@/lib/gameTab";
import { drawArea, mapPick } from "@/lib/mapOverlays";
import {
    cancelPrepare,
    currentAreaKey,
    isUntouchedArea,
    markStationsChosen,
    missingAhead,
    prepareArea,
    preparedArea,
    prepareRun,
    stationsChosen,
    stationSetupRequest,
} from "@/lib/prepareArea";
import { room } from "@/lib/share/roomSession";

/** Keys of the areas whose card was closed. */
const closedFor = persistentAtom<string[]>("setupCardClosed", [], {
    encode: JSON.stringify,
    decode: JSON.parse,
});

const Row = ({
    done,
    title,
    status,
    failed,
    action,
    onClick,
}: {
    done: boolean;
    title: string;
    status?: string;
    failed?: boolean;
    action: string;
    onClick: () => void;
}) => {
    const Icon = done ? Check : Circle;
    return (
        <div className="flex min-h-11 items-center gap-2 py-0.5">
            <Icon
                role="img"
                aria-label={done ? "Done" : "Not done"}
                className={`size-4 shrink-0 ${done ? "" : "text-muted-foreground"}`}
            />
            <div className="min-w-0 flex-1 leading-tight">
                <p className="truncate text-[15px]">{title}</p>
                {status && (
                    <p
                        role="status"
                        className={`truncate text-[13px] ${failed ? "text-destructive" : "text-muted-foreground"}`}
                    >
                        {status}
                    </p>
                )}
            </div>
            <Button
                variant="outline"
                size="sm"
                className="h-11 shrink-0"
                aria-label={`${action}: ${title}`}
                onClick={onClick}
            >
                {action}
            </Button>
        </div>
    );
};

/** Suggests the next steps once a new game area is on the map. */
export const SetupCard = () => {
    // Also changes with everything that `isUntouchedArea` reads
    const $key = useStore(currentAreaKey);
    const $prepared = useStore(preparedArea);
    const $run = useStore(prepareRun);
    const $missing = useStore(missingAhead);
    const $chosen = useStore(stationsChosen);
    const $closed = useStore(closedFor);
    const $panel = useStore(panel);
    const $pick = useStore(mapPick).pick;
    const $drawing = useStore(drawArea);
    const $room = useStore(room);
    const $tutorial = useStore(showTutorial);
    const $boundary = useStore(mapGeoJSON);
    const $poly = useStore(polyGeoJSON);
    const $location = useStore(mapGeoLocation);

    const prepared = $prepared?.key === $key;
    const chosen = $chosen.includes($key);

    if (
        !$boundary ||
        $panel !== "map" ||
        $pick ||
        $drawing ||
        // In a room the game area is prepared by itself
        $room ||
        $tutorial ||
        isUntouchedArea() ||
        $closed.includes($key) ||
        (prepared && chosen)
    ) {
        return null;
    }

    const loading = $run?.state === "loading";
    const run = $run && ($run.key === $key || loading) ? $run : null;
    const failures = run?.failures;
    const name = $poly ? areaLabel($poly) : $location.properties.name;

    return (
        <section
            aria-label="Set up the game"
            className="pointer-events-auto w-full max-w-[420px] rounded-md border border-input bg-card py-1 pl-3 pr-1 text-card-foreground shadow"
        >
            <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 truncate text-[15px] font-semibold">
                    {name} is ready to set up
                </p>
                <button
                    type="button"
                    aria-label="Close"
                    className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => closedFor.set([...$closed, $key].slice(-20))}
                >
                    <X className="size-4" aria-hidden />
                </button>
            </div>
            <Row
                done={prepared}
                title="Prepare game area"
                status={
                    loading
                        ? run?.progress
                        : failures
                          ? "Some downloads failed"
                          : prepared
                            ? $missing === $key
                                ? "Ready, some maps still missing"
                                : "Ready"
                            : "For faster answers"
                }
                failed={!!failures}
                action={
                    loading
                        ? "Cancel"
                        : failures
                          ? "Retry"
                          : prepared
                            ? "Again"
                            : "Prepare"
                }
                onClick={
                    loading ? cancelPrepare : () => void prepareArea(failures)
                }
            />
            <Row
                done={chosen}
                title="Choose stations"
                action="Choose"
                onClick={() => {
                    markStationsChosen();
                    openGameSetup("stations");
                    stationSetupRequest.set(stationSetupRequest.get() + 1);
                }}
            />
        </section>
    );
};
