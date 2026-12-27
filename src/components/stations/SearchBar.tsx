import { useStore } from "@nanostores/react";
import * as L from "leaflet";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { panel } from "@/lib/appearance";
import { drawingQuestionKey } from "@/lib/context";
import { drawArea, mapPick } from "@/lib/mapOverlays";
import { searchState, stationSearch, stopSearch } from "@/lib/searchStation";

/** Says on the map that only one zone is shown, while the panel is closed. */
export const SearchBar = () => {
    const search = useStore(stationSearch);
    const found = useStore(searchState);
    const $panel = useStore(panel);
    const { pick } = useStore(mapPick);
    const drawing = useStore(drawArea);
    const drawingKey = useStore(drawingQuestionKey);
    const ref = useRef<HTMLDivElement>(null);
    // The bar of MapBar takes the same place
    const shown =
        !!search && $panel === "map" && !pick && !drawing && drawingKey === -1;

    useEffect(() => {
        if (!ref.current) return;
        L.DomEvent.disableClickPropagation(ref.current);
        L.DomEvent.disableScrollPropagation(ref.current);
    }, [shown]);

    if (!shown) return null;

    const name = found?.state === "ready" ? found.name : "…";
    return (
        <div ref={ref} className="jl-bar" role="status">
            <span className="min-w-0">
                {search.theirs
                    ? "Their map: "
                    : search.hider
                      ? "Your zone: "
                      : "Searching "}
                {name}
                {found?.state === "ready" && found.problems.length > 0 && (
                    <span className="block text-[13px] text-destructive">
                        {found.problems[0]}
                    </span>
                )}
            </span>
            <Button
                variant="outline"
                className="h-10 shrink-0"
                onClick={stopSearch}
            >
                Stop
            </Button>
        </div>
    );
};
